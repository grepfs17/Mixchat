import { describe, it, expect } from "vitest";
import { Parser, YTNodes } from "youtubei.js";
import {
  applyBridgeActions,
  bridgeSessionMatches,
} from "../../../src/pages/api/youtube-stream-chat";

function makeHeldItem(id = "held-1") {
  return {
    is: (node: unknown) => node === YTNodes.LiveChatAutoModMessage,
    id,
    timestamp: Date.now(),
    header_text: { toString: () => "Held for review" },
    auto_moderated_item: {
      is: () => false,
      author: {
        name: { toString: () => "alice" },
        id: "UC-alice",
        thumbnails: [],
      },
      message: { runs: [{ text: "buy followers" }] },
      timestamp: String(Date.now()),
    },
    moderation_buttons: [{ text: "Approve", is_disabled: false }],
  };
}

function addAction(item: any) {
  return {
    is: (node: unknown) => node === YTNodes.AddChatItemAction,
    as: () => ({ item }),
  };
}

function removeAction(id: string) {
  return {
    is: (node: unknown) => node === YTNodes.RemoveChatItemAction,
    target_item_id: id,
  };
}

function replaceAction(id: string, item: any) {
  return {
    is: (node: unknown) => node === YTNodes.ReplaceChatItemAction,
    target_item_id: id,
    replacement_item: item,
  };
}

function authorRemovalAction(channelId: string) {
  return {
    is: (node: unknown) =>
      node === YTNodes.MarkChatItemsByAuthorAsDeletedAction,
    external_channel_id: channelId,
  };
}

function makeSession() {
  const chunks: string[] = [];
  return {
    key: "video12345:auth",
    authenticated: true,
    viewerName: "@alice",
    messages: [] as any[],
    seenIds: new Set<string>(),
    deletedIds: new Map<string, string>(),
    automodItems: new Map<string, any>(),
    clients: new Map([
      [
        "client-1",
        {
          controller: {
            enqueue: (chunk: string) => chunks.push(chunk),
          },
        },
      ],
    ]),
  } as any;
}

describe("applyBridgeActions", () => {
  it("adds an AutoMod hold and broadcasts it", () => {
    const session = makeSession();

    expect(applyBridgeActions(session, [addAction(makeHeldItem())])).toBe(1);

    expect(session.messages).toHaveLength(1);
    expect(session.messages[0].messageType).toBe("automod");
    expect(session.automodItems.get("held-1")).toBeDefined();
    expect(session.seenIds.has("held-1")).toBe(true);
  });

  it("ignores a hold that the server session already has", () => {
    const session = makeSession();
    session.seenIds.add("held-1");

    expect(applyBridgeActions(session, [addAction(makeHeldItem())])).toBe(0);
    expect(session.messages).toHaveLength(0);
  });

  it("removes a hold when the bridge reports it resolved", () => {
    const session = makeSession();
    applyBridgeActions(session, [addAction(makeHeldItem())]);

    expect(applyBridgeActions(session, [removeAction("held-1")])).toBe(1);

    expect(session.messages).toHaveLength(0);
    expect(session.automodItems.has("held-1")).toBe(false);
    expect(session.seenIds.has("held-1")).toBe(false);
  });

  it("does not touch regular chat messages", () => {
    const session = makeSession();
    session.messages.push({ id: "chat-1", messageType: undefined });

    expect(applyBridgeActions(session, [removeAction("chat-1")])).toBe(0);
    expect(session.messages).toHaveLength(1);
  });

  it("replaces a hold when YouTube returns a new AutoMod item id", () => {
    const session = makeSession();
    applyBridgeActions(session, [addAction(makeHeldItem("old-hold"))]);

    expect(
      applyBridgeActions(session, [
        replaceAction("old-hold", makeHeldItem("new-hold")),
      ]),
    ).toBe(1);

    expect(session.messages.map((m: any) => m.id)).toEqual(["new-hold"]);
    expect(session.automodItems.has("old-hold")).toBe(false);
    expect(session.automodItems.has("new-hold")).toBe(true);
  });

  it("removes a hold when the bridge deletes the author's messages", () => {
    const session = makeSession();
    applyBridgeActions(session, [addAction(makeHeldItem())]);

    expect(applyBridgeActions(session, [authorRemovalAction("UC-alice")])).toBe(
      1,
    );

    expect(session.messages).toHaveLength(0);
    expect(session.automodItems.size).toBe(0);
  });

  it("does not re-add a hold after the bridge removed it", () => {
    const session = makeSession();
    applyBridgeActions(session, [addAction(makeHeldItem())]);
    applyBridgeActions(session, [removeAction("held-1")]);

    expect(applyBridgeActions(session, [addAction(makeHeldItem())])).toBe(0);
    expect(session.messages).toHaveLength(0);
  });
});

describe("ingestBridgeChat raw shape", () => {
  it("parses a real get_live_chat AutoMod response", () => {
    const raw = {
      continuationContents: {
        liveChatContinuation: {
          viewerName: "@masterofhollows550",
          actions: [
            {
              addChatItemAction: {
                item: {
                  liveChatAutoModMessageRenderer: {
                    id: "held-abc",
                    timestampUsec: "1764000000000000",
                    headerText: {
                      runs: [{ text: "This message is held for review." }],
                    },
                    autoModeratedItem: {
                      liveChatTextMessageRenderer: {
                        id: "msg-1",
                        timestampUsec: "1764000000000000",
                        authorName: { simpleText: "@mr_jskully" },
                        authorPhoto: { thumbnails: [] },
                        authorBadges: [],
                        authorExternalChannelId: "UC123",
                        message: { runs: [{ text: "tyty friend" }] },
                      },
                    },
                    moderationButtons: [
                      {
                        buttonRenderer: {
                          text: { runs: [{ text: "Show" }] },
                          isDisabled: false,
                        },
                      },
                      {
                        buttonRenderer: {
                          text: { runs: [{ text: "Hide" }] },
                          isDisabled: false,
                        },
                      },
                    ],
                  },
                },
              },
            },
          ],
          continuations: [
            {
              invalidationContinuationData: {
                continuation: "token",
                timeoutMs: 1000,
              },
            },
          ],
        },
      },
    };

    const parsed = Parser.parseResponse(raw as any);
    const contents: any = parsed.continuation_contents;
    expect(contents.viewer_name).toBe("@masterofhollows550");

    const session = makeSession();
    expect(applyBridgeActions(session, contents.actions)).toBe(1);
    expect(session.messages[0]).toMatchObject({
      id: "held-abc",
      author: "@mr_jskully",
      messageType: "automod",
    });
    expect(session.messages[0].parts[0].text).toBe("tyty friend");
    expect(
      session.messages[0].automodButtons.map((b: any) => b.text),
    ).toEqual(["Show", "Hide"]);
  });
});

describe("bridgeSessionMatches", () => {
  const session = {
    key: "video12345:u:abc",
    authenticated: true,
    viewerName: "@MasterOfHollows550",
  };

  it("matches the signed-in viewer regardless of @ and case", () => {
    expect(
      bridgeSessionMatches(session, "video12345", "masterofhollows550"),
    ).toBe(true);
  });

  it("rejects another viewer so holds do not leak", () => {
    expect(
      bridgeSessionMatches(
        { ...session, viewerName: "@someone-else" },
        "video12345",
        "masterofhollows550",
      ),
    ).toBe(false);
  });

  it("rejects anonymous sessions and other videos", () => {
    expect(
      bridgeSessionMatches(
        { ...session, authenticated: false },
        "video12345",
        "masterofhollows550",
      ),
    ).toBe(false);
    expect(
      bridgeSessionMatches(session, "otherVideo1", "masterofhollows550"),
    ).toBe(false);
  });

  it("rejects an empty bridge viewer", () => {
    expect(bridgeSessionMatches(session, "video12345", "")).toBe(false);
  });
});
