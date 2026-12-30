import { useCallback, useReducer } from "react";
import { FaPlus, FaTrash, FaPencilAlt } from "react-icons/fa";
import { SiKick } from "react-icons/si";
import {
  getKickLinks,
  addKickLink,
  removeKickLink,
  toggleKickLinkActive,
  updateKickLink,
  normalizeKickSlug,
  kickProfileUrl,
} from "../lib/kickLinks";
import type { KickLink } from "../lib/kickLinks";
import type { TwitchChannel } from "./AppContainer";
import LinkChannelPicker from "./LinkChannelPicker";

export interface KickOwnChannel {
  id: string;
  name: string;
  displayName: string;
  profileImageUrl?: string;
}

interface KickLinkerProps {
  availableChannels: TwitchChannel[];
  ownChannel?: KickOwnChannel;
  onClose: () => void;
  onLinksChanged?: () => void;
}

interface State {
  kickLinks: KickLink[];
  selectedChannelId: string;
  searchQuery: string;
  kickInput: string;
  error: string;
  ownKickInput: string;
  ownError: string;
  editingId: string | null;
  editValue: string;
  editError: string;
}

type Action =
  | { type: "SET_LINKS"; payload: KickLink[] }
  | { type: "SET_SEARCH_QUERY"; payload: string }
  | { type: "SET_SELECTED_CHANNEL"; payload: { id: string; query: string } }
  | { type: "SET_KICK_INPUT"; payload: string }
  | { type: "RESET_ADD_FORM"; payload: KickLink[] }
  | { type: "SET_ADD_ERROR"; payload: string }
  | { type: "SET_OWN_KICK_INPUT"; payload: string }
  | { type: "RESET_OWN_FORM"; payload: KickLink[] }
  | { type: "SET_OWN_ERROR"; payload: string }
  | { type: "START_EDIT"; payload: { id: string; value: string } }
  | { type: "SET_EDIT_VALUE"; payload: string }
  | { type: "SET_EDIT_ERROR"; payload: string }
  | { type: "CANCEL_EDIT" }
  | { type: "FINISH_EDIT"; payload: KickLink[] };

function initLinks(links: KickLink[]): State {
  return {
    kickLinks: links,
    selectedChannelId: "",
    searchQuery: "",
    kickInput: "",
    error: "",
    ownKickInput: "",
    ownError: "",
    editingId: null,
    editValue: "",
    editError: "",
  };
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "SET_LINKS":
      return { ...state, kickLinks: action.payload };
    case "SET_SEARCH_QUERY":
      return { ...state, searchQuery: action.payload, selectedChannelId: "" };
    case "SET_SELECTED_CHANNEL":
      return {
        ...state,
        selectedChannelId: action.payload.id,
        searchQuery: action.payload.query,
      };
    case "SET_KICK_INPUT":
      return { ...state, kickInput: action.payload, error: "" };
    case "RESET_ADD_FORM":
      return {
        ...state,
        kickLinks: action.payload,
        selectedChannelId: "",
        searchQuery: "",
        kickInput: "",
        error: "",
      };
    case "SET_ADD_ERROR":
      return { ...state, error: action.payload };
    case "SET_OWN_KICK_INPUT":
      return { ...state, ownKickInput: action.payload, ownError: "" };
    case "RESET_OWN_FORM":
      return {
        ...state,
        kickLinks: action.payload,
        ownKickInput: "",
        ownError: "",
      };
    case "SET_OWN_ERROR":
      return { ...state, ownError: action.payload };
    case "START_EDIT":
      return {
        ...state,
        editingId: action.payload.id,
        editValue: action.payload.value,
        editError: "",
      };
    case "SET_EDIT_VALUE":
      return { ...state, editValue: action.payload, editError: "" };
    case "SET_EDIT_ERROR":
      return { ...state, editError: action.payload };
    case "CANCEL_EDIT":
      return { ...state, editingId: null, editValue: "", editError: "" };
    case "FINISH_EDIT":
      return {
        ...state,
        kickLinks: action.payload,
        editingId: null,
        editValue: "",
        editError: "",
      };
    default:
      return state;
  }
}

export default function KickLinker({
  availableChannels,
  ownChannel,
  onClose,
  onLinksChanged,
}: KickLinkerProps) {
  const [state, dispatch] = useReducer(reducer, getKickLinks(), initLinks);
  const {
    kickLinks,
    selectedChannelId,
    searchQuery,
    kickInput,
    error,
    ownKickInput,
    ownError,
    editingId,
    editValue,
    editError,
  } = state;

  const handleAddLink = () => {
    if (!selectedChannelId || !kickInput.trim()) return;
    const slug = normalizeKickSlug(kickInput);
    if (!slug) {
      dispatch({
        type: "SET_ADD_ERROR",
        payload:
          "Please enter a valid Kick channel or URL (e.g. username or https://kick.com/username)",
      });
      return;
    }
    const channel = availableChannels.find((c) => c.id === selectedChannelId);
    if (channel) {
      addKickLink({
        twitchChannelId: channel.id,
        twitchDisplayName: channel.displayName,
        kickSlug: slug,
      });
      dispatch({ type: "RESET_ADD_FORM", payload: getKickLinks() });
      onLinksChanged?.();
    }
  };

  const handleAddOwnLink = () => {
    if (!ownChannel || !ownKickInput.trim()) return;
    const slug = normalizeKickSlug(ownKickInput);
    if (!slug) {
      dispatch({
        type: "SET_OWN_ERROR",
        payload:
          "Please enter a valid Kick channel or URL (e.g. username or https://kick.com/username)",
      });
      return;
    }
    addKickLink({
      twitchChannelId: ownChannel.id,
      twitchDisplayName: ownChannel.displayName,
      kickSlug: slug,
    });
    dispatch({ type: "RESET_OWN_FORM", payload: getKickLinks() });
    onLinksChanged?.();
  };

  const handleRemoveLink = (twitchChannelId: string) => {
    removeKickLink(twitchChannelId);
    dispatch({ type: "SET_LINKS", payload: getKickLinks() });
    onLinksChanged?.();
  };

  const handleToggleActive = (twitchChannelId: string) => {
    toggleKickLinkActive(twitchChannelId);
    dispatch({ type: "SET_LINKS", payload: getKickLinks() });
    onLinksChanged?.();
  };

  const handleEditStart = (twitchChannelId: string, current: string) => {
    dispatch({
      type: "START_EDIT",
      payload: { id: twitchChannelId, value: current },
    });
  };

  const handleEditSave = () => {
    if (!editingId) return;
    const slug = normalizeKickSlug(editValue);
    if (!slug) {
      dispatch({
        type: "SET_EDIT_ERROR",
        payload: "Please enter a valid Kick channel or URL",
      });
      return;
    }
    updateKickLink(editingId, slug);
    dispatch({ type: "FINISH_EDIT", payload: getKickLinks() });
    onLinksChanged?.();
  };

  const handleEditCancel = () => {
    dispatch({ type: "CANCEL_EDIT" });
  };

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    },
    [onClose],
  );

  const isAlreadyLinked = (channelId: string) =>
    kickLinks.some((l) => l.twitchChannelId === channelId);

  const unlinkedChannels = availableChannels.filter(
    (c) => c.id !== ownChannel?.id && !isAlreadyLinked(c.id),
  );
  const filteredChannels =
    searchQuery.trim() === ""
      ? unlinkedChannels
      : unlinkedChannels.filter(
          (c) =>
            c.displayName.toLowerCase().includes(searchQuery.toLowerCase()) ||
            c.name.toLowerCase().includes(searchQuery.toLowerCase()),
        );

  return (
    <div className="ytlinker-overlay" onClick={onClose}>
      <div
        className="ytlinker-manager tiktok-linker kick-linker"
        role="dialog"
        aria-modal="true"
        aria-label="Link Kick Channels"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <h2>
          <SiKick
            style={{
              color: "var(--color-kick)",
              marginRight: "8px",
              verticalAlign: "middle",
            }}
          />
          Link Kick Channels
        </h2>
        <p className="ytlinker-subtitle">
          Link a Kick channel to a followed streamer to see their Kick live
          chat, emotes, moderation tools and embed player
        </p>

        {ownChannel && (
          <div className="ytlinker-add-section">
            <div className="ytlinker-inputs">
              <div className="ytlinker-url-input">
                <label
                  className="ytlinker-label"
                  htmlFor="kick-linker-own-input"
                >
                  Your Kick channel ({ownChannel.displayName})
                </label>
                <input
                  id="kick-linker-own-input"
                  type="text"
                  placeholder="username or https://kick.com/username"
                  aria-label="Your Kick channel or URL"
                  value={ownKickInput}
                  onChange={(e) => {
                    dispatch({
                      type: "SET_OWN_KICK_INPUT",
                      payload: e.target.value,
                    });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (e.nativeEvent.isComposing || e.keyCode === 229)
                        return;
                      handleAddOwnLink();
                    }
                  }}
                  className="ytlinker-search"
                />
              </div>
            </div>

            {ownError && <div className="ytlinker-error">{ownError}</div>}

            <button
              type="button"
              className="ytlinker-add-button"
              onClick={handleAddOwnLink}
              disabled={!normalizeKickSlug(ownKickInput)}
            >
              <FaPlus /> Link your channel
            </button>
          </div>
        )}

        <div className="ytlinker-add-section">
          <div className="ytlinker-inputs">
            <LinkChannelPicker
              inputId="kick-linker-channel-search"
              label="Twitch Channel"
              searchQuery={searchQuery}
              onSearchQueryChange={(value) =>
                dispatch({ type: "SET_SEARCH_QUERY", payload: value })
              }
              channels={filteredChannels}
              emptyMessage={
                searchQuery
                  ? "No channels match your search"
                  : "All followed channels already have a Kick link"
              }
              selectedChannelId={selectedChannelId}
              selectedDisplay={
                unlinkedChannels.find((c) => c.id === selectedChannelId)
                  ?.displayName || searchQuery
              }
              onSelect={(channel) =>
                dispatch({
                  type: "SET_SELECTED_CHANNEL",
                  payload: { id: channel.id, query: channel.displayName },
                })
              }
            />

            <div className="ytlinker-url-input">
              <label className="ytlinker-label" htmlFor="kick-linker-input">
                Kick Channel or URL
              </label>
              <input
                id="kick-linker-input"
                type="text"
                placeholder="username or https://kick.com/username"
                aria-label="Kick channel or URL"
                value={kickInput}
                onChange={(e) => {
                  dispatch({
                    type: "SET_KICK_INPUT",
                    payload: e.target.value,
                  });
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    handleAddLink();
                  }
                }}
                className="ytlinker-search"
              />
            </div>
          </div>

          {error && <div className="ytlinker-error">{error}</div>}

          <button
            type="button"
            className="ytlinker-add-button"
            onClick={handleAddLink}
            disabled={!selectedChannelId || !normalizeKickSlug(kickInput)}
          >
            <FaPlus /> Link
          </button>
        </div>

        <div className="ytlinker-items">
          {kickLinks.length === 0 ? (
            <p className="ytlinker-empty">No Kick channels linked yet</p>
          ) : (
            kickLinks.map((link) => {
              const channel =
                availableChannels.find((c) => c.id === link.twitchChannelId) ||
                (ownChannel?.id === link.twitchChannelId
                  ? ownChannel
                  : undefined);
              const isActive = link.active !== false;
              const isEditing = editingId === link.twitchChannelId;
              return (
                <div
                  key={link.twitchChannelId}
                  className={`ytlinker-item${!isActive ? " ytlinker-item--inactive" : ""}${isEditing ? " ytlinker-item--editing" : ""}`}
                >
                  <div className="ytlinker-item-info">
                    {channel?.profileImageUrl && (
                      <img
                        src={channel.profileImageUrl}
                        alt=""
                        className="item-avatar"
                      />
                    )}
                    <div className="ytlinker-item-details">
                      <div className="ytlinker-item-name">
                        {link.twitchDisplayName}
                      </div>
                      {isEditing ? (
                        <div className="ytlinker-edit-row">
                          <input
                            type="text"
                            value={editValue}
                            onChange={(e) => {
                              dispatch({
                                type: "SET_EDIT_VALUE",
                                payload: e.target.value,
                              });
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                if (
                                  e.nativeEvent.isComposing ||
                                  e.keyCode === 229
                                )
                                  return;
                                handleEditSave();
                              }
                              if (e.key === "Escape") handleEditCancel();
                            }}
                            className="ytlinker-edit-input"
                            aria-label="Edit Kick channel"
                            autoFocus
                          />
                          {editError && (
                            <div className="ytlinker-error">{editError}</div>
                          )}
                        </div>
                      ) : (
                        <a
                          href={kickProfileUrl(link.kickSlug)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ytlinker-item-url"
                        >
                          {link.kickSlug}
                        </a>
                      )}
                    </div>
                  </div>
                  <div className="ytlinker-item-actions">
                    {isEditing ? (
                      <>
                        <button
                          type="button"
                          className="ytlinker-edit-save"
                          onClick={handleEditSave}
                          title="Save changes"
                        >
                          ✓
                        </button>
                        <button
                          type="button"
                          className="ytlinker-edit-cancel"
                          onClick={handleEditCancel}
                          title="Cancel edit"
                        >
                          ✕
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="ytlinker-edit-button"
                          onClick={() =>
                            handleEditStart(link.twitchChannelId, link.kickSlug)
                          }
                          title="Edit Kick channel"
                        >
                          <FaPencilAlt />
                        </button>
                        <button
                          type="button"
                          className={`ytlinker-toggle${isActive ? " ytlinker-toggle--active" : ""}`}
                          onClick={() =>
                            handleToggleActive(link.twitchChannelId)
                          }
                          title={isActive ? "Deactivate link" : "Activate link"}
                          aria-label={
                            isActive
                              ? "Deactivate Kick link"
                              : "Activate Kick link"
                          }
                        >
                          <span className="ytlinker-toggle-track">
                            <span className="ytlinker-toggle-thumb" />
                          </span>
                        </button>
                        <button
                          type="button"
                          className="ytlinker-remove-button"
                          onClick={() => handleRemoveLink(link.twitchChannelId)}
                          title="Remove Kick link"
                        >
                          <FaTrash />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <button
          type="button"
          className="ytlinker-close-button"
          onClick={onClose}
        >
          Close
        </button>
      </div>
    </div>
  );
}
