import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";
import protobuf from "protobufjs";

/**
 * gRPC transport for `liveChatMessages.streamList`.
 *
 * The endpoint is gRPC-only. The proto below is the subset of
 * `stream_list.proto` that Mixchat consumes. It is parsed at runtime so the
 * bundled server does not need a separate .proto file on disk.
 */
const PROTO_SOURCE = `
syntax = "proto2";

package youtube.api.v3;

service V3DataLiveChatMessageService {
  rpc StreamList(LiveChatMessageListRequest)
      returns (stream LiveChatMessageListResponse) {}
}

message LiveChatMessageListRequest {
  optional string live_chat_id = 1;
  optional string hl = 2;
  optional uint32 profile_image_size = 3;
  optional uint32 max_results = 98;
  optional string page_token = 99;
  repeated string part = 100;
}

message LiveChatMessageListResponse {
  optional string kind = 200;
  optional string etag = 201;
  optional string offline_at = 2;
  optional PageInfo page_info = 1004;
  optional string next_page_token = 100602;
  repeated LiveChatMessage items = 1007;
  optional LiveChatMessage active_poll_item = 1008;
}

message LiveChatMessage {
  optional string kind = 200;
  optional string etag = 201;
  optional string id = 101;
  optional LiveChatMessageSnippet snippet = 2;
  optional LiveChatMessageAuthorDetails author_details = 3;
}

message LiveChatMessageAuthorDetails {
  optional string channel_id = 10101;
  optional string channel_url = 102;
  optional string display_name = 103;
  optional string profile_image_url = 104;
  optional bool is_verified = 4;
  optional bool is_chat_owner = 5;
  optional bool is_chat_sponsor = 6;
  optional bool is_chat_moderator = 7;
}

message LiveChatMessageSnippet {
  message TypeWrapper {
    enum Type {
      INVALID_TYPE = 0;
      TEXT_MESSAGE_EVENT = 1;
      TOMBSTONE = 2;
      FAN_FUNDING_EVENT = 3;
      CHAT_ENDED_EVENT = 4;
      SPONSOR_ONLY_MODE_STARTED_EVENT = 5;
      SPONSOR_ONLY_MODE_ENDED_EVENT = 6;
      NEW_SPONSOR_EVENT = 7;
      MEMBER_MILESTONE_CHAT_EVENT = 17;
      MEMBERSHIP_GIFTING_EVENT = 18;
      GIFT_MEMBERSHIP_RECEIVED_EVENT = 19;
      USER_BANNED_EVENT = 10;
      SUPER_CHAT_EVENT = 15;
      SUPER_STICKER_EVENT = 16;
      POLL_EVENT = 20;
      GIFT_EVENT = 21;
    }
  }
  optional TypeWrapper.Type type = 1;
  optional string live_chat_id = 201;
  optional string author_channel_id = 301;
  optional string published_at = 4;
  optional bool has_display_content = 17;
  optional string display_message = 16;
  oneof displayed_content {
    LiveChatTextMessageDetails text_message_details = 19;
    LiveChatUserBannedMessageDetails user_banned_details = 22;
    LiveChatSuperChatDetails super_chat_details = 27;
    LiveChatSuperStickerDetails super_sticker_details = 28;
    LiveChatNewSponsorDetails new_sponsor_details = 29;
    LiveChatMemberMilestoneChatDetails member_milestone_chat_details = 30;
    LiveChatMembershipGiftingDetails membership_gifting_details = 31;
    LiveChatGiftMembershipReceivedDetails gift_membership_received_details = 32;
    LiveChatPollDetails poll_details = 33;
  }
}

message LiveChatTextMessageDetails {
  optional string message_text = 1;
}

message LiveChatUserBannedMessageDetails {
  message BanTypeWrapper {
    enum BanType {
      PERMANENT = 1;
      TEMPORARY = 2;
    }
  }
  optional ChannelProfileDetails banned_user_details = 1;
  optional BanTypeWrapper.BanType ban_type = 2;
  optional uint64 ban_duration_seconds = 4;
}

message LiveChatSuperChatDetails {
  optional uint64 amount_micros = 1;
  optional string currency = 2;
  optional string amount_display_string = 3;
  optional string user_comment = 4;
  optional uint32 tier = 5;
}

message LiveChatSuperStickerDetails {
  optional uint64 amount_micros = 1;
  optional string currency = 2;
  optional string amount_display_string = 3;
  optional uint32 tier = 4;
  optional SuperStickerMetadata super_sticker_metadata = 5;
}

message LiveChatNewSponsorDetails {
  optional string member_level_name = 1;
  optional bool is_upgrade = 2;
}

message LiveChatMemberMilestoneChatDetails {
  optional string member_level_name = 1;
  optional uint32 member_month = 2;
  optional string user_comment = 3;
}

message LiveChatMembershipGiftingDetails {
  optional int32 gift_memberships_count = 1;
  optional string gift_memberships_level_name = 2;
}

message LiveChatGiftMembershipReceivedDetails {
  optional string member_level_name = 1;
  optional string gifter_channel_id = 2;
  optional string associated_membership_gifting_message_id = 3;
}

message LiveChatPollDetails {
  message PollMetadata {
    message PollOption {
      optional string option_text = 1;
      optional int64 tally = 2;
    }
    optional string question_text = 1;
    repeated PollOption options = 2;
  }
  message PollStatusWrapper {
    enum PollStatus {
      UNKNOWN = 0;
      ACTIVE = 1;
      CLOSED = 2;
    }
  }
  optional PollMetadata metadata = 1;
  optional PollStatusWrapper.PollStatus status = 2;
}

message SuperStickerMetadata {
  optional string sticker_id = 1;
  optional string alt_text = 2;
  optional string alt_text_language = 3;
}

message ChannelProfileDetails {
  optional string channel_id = 101;
  optional string channel_url = 2;
  optional string display_name = 3;
  optional string profile_image_url = 4;
}

message PageInfo {
  optional int32 total_results = 1;
  optional int32 results_per_page = 2;
}
`;

let serviceCtor: any = null;
let loadError: Error | null = null;

function getServiceCtor(): any {
  if (serviceCtor) return serviceCtor;
  if (loadError) throw loadError;

  try {
    const root = protobuf.parse(PROTO_SOURCE).root;
    const packageDefinition = protoLoader.fromJSON(root.toJSON(), {
      keepCase: true,
      longs: String,
      enums: String,
      defaults: true,
      oneofs: true,
    });
    const grpcObject = grpc.loadPackageDefinition(packageDefinition) as any;
    serviceCtor = grpcObject?.youtube?.api?.v3?.V3DataLiveChatMessageService;
    if (!serviceCtor) throw new Error("gRPC service definition not found");
    return serviceCtor;
  } catch (err) {
    loadError = err instanceof Error ? err : new Error(String(err));
    throw loadError;
  }
}

/** True when the bundled gRPC service can be created. */
export function isGrpcChatAvailable(): boolean {
  try {
    getServiceCtor();
    return true;
  } catch {
    return false;
  }
}

function camelKey(key: string): string {
  return key.replace(/_([a-z])/g, (_match, letter: string) =>
    letter.toUpperCase(),
  );
}

/**
 * Converts the protobuf response to the REST JSON shape so the existing
 * parser can consume both transports.
 */
export function normaliseGrpcResponse(value: any): any {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(normaliseGrpcResponse);
  if (typeof value !== "object") return value;

  const out: Record<string, any> = {};
  for (const [key, val] of Object.entries(value)) {
    out[camelKey(key)] = normaliseGrpcResponse(val);
  }

  // Enum values arrive as TEXT_MESSAGE_EVENT. The parser uses the REST
  // spelling, textMessageEvent.
  if (typeof out.type === "string" && out.type.includes("_")) {
    out.type = out.type
      .toLowerCase()
      .replace(/_([a-z])/g, (_match, letter: string) => letter.toUpperCase());
  }

  return out;
}

export interface LiveChatStreamHandle {
  cancel: () => void;
}

/**
 * Builds the StreamList request. The gRPC serializer expects camelCase
 * message keys even when @grpc/proto-loader is created with keepCase: true.
 * Snake_case keys are silently dropped, so the server sees an empty
 * liveChatId and returns INVALID_ARGUMENT.
 */
export function buildStreamListRequest(options: {
  liveChatId: string;
  pageToken?: string;
}): Record<string, unknown> {
  return {
    liveChatId: options.liveChatId,
    part: ["snippet", "authorDetails"],
    maxResults: 20,
    ...(options.pageToken ? { pageToken: options.pageToken } : {}),
  };
}

export interface LiveChatStreamOptions {
  liveChatId: string;
  accessToken: string;
  pageToken?: string;
  onResponse: (response: any) => void;
  onError: (error: Error & { code?: number }) => void;
  onEnd: () => void;
}

/**
 * Opens a server-streaming gRPC connection to
 * `youtube.api.v3.V3DataLiveChatMessageService/StreamList`.
 */
export function openLiveChatStream(
  options: LiveChatStreamOptions,
): LiveChatStreamHandle {
  const Service = getServiceCtor();
  const client = new Service(
    "youtube.googleapis.com:443",
    grpc.credentials.createSsl(),
  );
  const metadata = new grpc.Metadata();
  metadata.set("authorization", `Bearer ${options.accessToken}`);

  const request = buildStreamListRequest({
    liveChatId: options.liveChatId,
    pageToken: options.pageToken,
  });

  let cancelled = false;
  const call = client.streamList(request, metadata);

  call.on("data", (response: any) => {
    if (cancelled) return;
    try {
      options.onResponse(normaliseGrpcResponse(response));
    } catch (err) {
      options.onError(err instanceof Error ? err : new Error(String(err)));
    }
  });

  call.on("error", (err: any) => {
    if (cancelled) return;
    options.onError(err);
  });

  call.on("end", () => {
    if (cancelled) return;
    options.onEnd();
  });

  return {
    cancel: () => {
      cancelled = true;
      try {
        call.cancel();
      } catch {}
      try {
        client.close();
      } catch {}
    },
  };
}
