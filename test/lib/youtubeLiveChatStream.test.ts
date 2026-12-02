import { describe, expect, it } from "vitest";
import {
  buildStreamListRequest,
  isGrpcChatAvailable,
  normaliseGrpcResponse,
} from "../../src/lib/youtubeLiveChatStream";

describe("youtubeLiveChatStream", () => {
  it("loads the StreamList gRPC service", () => {
    expect(isGrpcChatAvailable()).toBe(true);
  });

  it("builds a camelCase StreamList request", () => {
    expect(buildStreamListRequest({ liveChatId: "chat-1" })).toEqual({
      liveChatId: "chat-1",
      part: ["snippet", "authorDetails"],
      maxResults: 20,
    });
    expect(
      buildStreamListRequest({ liveChatId: "chat-1", pageToken: "next" }),
    ).toEqual({
      liveChatId: "chat-1",
      part: ["snippet", "authorDetails"],
      maxResults: 20,
      pageToken: "next",
    });
  });

  it("normalises protobuf keys and enum values", () => {
    const out = normaliseGrpcResponse({
      next_page_token: "t1",
      offline_at: "2026-12-01T12:00:00Z",
      items: [
        {
          id: "m1",
          snippet: {
            type: "TEXT_MESSAGE_EVENT",
            display_message: "hi",
          },
          author_details: {
            channel_id: "UC1",
            display_name: "Alice",
          },
        },
      ],
    });

    expect(out).toEqual({
      nextPageToken: "t1",
      offlineAt: "2026-12-01T12:00:00Z",
      items: [
        {
          id: "m1",
          snippet: {
            type: "textMessageEvent",
            displayMessage: "hi",
          },
          authorDetails: {
            channelId: "UC1",
            displayName: "Alice",
          },
        },
      ],
    });
  });
});
