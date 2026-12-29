import { useCallback, useReducer } from "react";
import { FaPlus, FaTrash, FaTiktok, FaPencilAlt } from "react-icons/fa";
import {
  getTikTokLinks,
  addTikTokLink,
  removeTikTokLink,
  toggleTikTokLinkActive,
  updateTikTokLink,
  normalizeTikTokUsername,
  tiktokProfileUrl,
} from "../lib/tiktokLinks";
import type { TikTokLink } from "../lib/tiktokLinks";
import type { TwitchChannel } from "../components/AppContainer";
import LinkChannelPicker from "./LinkChannelPicker";

export interface TikTokOwnChannel {
  id: string;
  name: string;
  displayName: string;
  profileImageUrl?: string;
}

interface TikTokLinkerProps {
  availableChannels: TwitchChannel[];
  ownChannel?: TikTokOwnChannel;
  onClose: () => void;
  onLinksChanged?: () => void;
}

interface State {
  tiktokLinks: TikTokLink[];
  selectedChannelId: string;
  searchQuery: string;
  tiktokInput: string;
  error: string;
  ownTiktokInput: string;
  ownError: string;
  editingId: string | null;
  editValue: string;
  editError: string;
}

type Action =
  | { type: "SET_LINKS"; payload: TikTokLink[] }
  | { type: "SET_SEARCH_QUERY"; payload: string }
  | { type: "SET_SELECTED_CHANNEL"; payload: { id: string; query: string } }
  | { type: "SET_TIKTOK_INPUT"; payload: string }
  | { type: "RESET_ADD_FORM"; payload: TikTokLink[] }
  | { type: "SET_ADD_ERROR"; payload: string }
  | { type: "SET_OWN_TIKTOK_INPUT"; payload: string }
  | { type: "RESET_OWN_FORM"; payload: TikTokLink[] }
  | { type: "SET_OWN_ERROR"; payload: string }
  | { type: "START_EDIT"; payload: { id: string; value: string } }
  | { type: "SET_EDIT_VALUE"; payload: string }
  | { type: "SET_EDIT_ERROR"; payload: string }
  | { type: "CANCEL_EDIT" }
  | { type: "FINISH_EDIT"; payload: TikTokLink[] };

function initLinks(links: TikTokLink[]): State {
  return {
    tiktokLinks: links,
    selectedChannelId: "",
    searchQuery: "",
    tiktokInput: "",
    error: "",
    ownTiktokInput: "",
    ownError: "",
    editingId: null,
    editValue: "",
    editError: "",
  };
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "SET_LINKS":
      return { ...state, tiktokLinks: action.payload };
    case "SET_SEARCH_QUERY":
      return { ...state, searchQuery: action.payload, selectedChannelId: "" };
    case "SET_SELECTED_CHANNEL":
      return {
        ...state,
        selectedChannelId: action.payload.id,
        searchQuery: action.payload.query,
      };
    case "SET_TIKTOK_INPUT":
      return { ...state, tiktokInput: action.payload, error: "" };
    case "RESET_ADD_FORM":
      return {
        ...state,
        tiktokLinks: action.payload,
        selectedChannelId: "",
        searchQuery: "",
        tiktokInput: "",
        error: "",
      };
    case "SET_ADD_ERROR":
      return { ...state, error: action.payload };
    case "SET_OWN_TIKTOK_INPUT":
      return { ...state, ownTiktokInput: action.payload, ownError: "" };
    case "RESET_OWN_FORM":
      return {
        ...state,
        tiktokLinks: action.payload,
        ownTiktokInput: "",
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
        tiktokLinks: action.payload,
        editingId: null,
        editValue: "",
        editError: "",
      };
    default:
      return state;
  }
}

export default function TikTokLinker({
  availableChannels,
  ownChannel,
  onClose,
  onLinksChanged,
}: TikTokLinkerProps) {
  const [state, dispatch] = useReducer(reducer, getTikTokLinks(), initLinks);
  const {
    tiktokLinks,
    selectedChannelId,
    searchQuery,
    tiktokInput,
    error,
    ownTiktokInput,
    ownError,
    editingId,
    editValue,
    editError,
  } = state;

  const handleAddLink = () => {
    if (!selectedChannelId || !tiktokInput.trim()) return;
    const username = normalizeTikTokUsername(tiktokInput);
    if (!username) {
      dispatch({
        type: "SET_ADD_ERROR",
        payload:
          "Please enter a valid TikTok username or URL (e.g. @username or https://www.tiktok.com/@username/live)",
      });
      return;
    }
    const channel = availableChannels.find((c) => c.id === selectedChannelId);
    if (channel) {
      addTikTokLink({
        twitchChannelId: channel.id,
        twitchDisplayName: channel.displayName,
        tiktokUsername: username,
      });
      dispatch({ type: "RESET_ADD_FORM", payload: getTikTokLinks() });
      onLinksChanged?.();
    }
  };

  const handleAddOwnLink = () => {
    if (!ownChannel || !ownTiktokInput.trim()) return;
    const username = normalizeTikTokUsername(ownTiktokInput);
    if (!username) {
      dispatch({
        type: "SET_OWN_ERROR",
        payload:
          "Please enter a valid TikTok username or URL (e.g. @username or https://www.tiktok.com/@username/live)",
      });
      return;
    }
    addTikTokLink({
      twitchChannelId: ownChannel.id,
      twitchDisplayName: ownChannel.displayName,
      tiktokUsername: username,
    });
    dispatch({ type: "RESET_OWN_FORM", payload: getTikTokLinks() });
    onLinksChanged?.();
  };

  const handleRemoveLink = (twitchChannelId: string) => {
    removeTikTokLink(twitchChannelId);
    dispatch({ type: "SET_LINKS", payload: getTikTokLinks() });
    onLinksChanged?.();
  };

  const handleToggleActive = (twitchChannelId: string) => {
    toggleTikTokLinkActive(twitchChannelId);
    dispatch({ type: "SET_LINKS", payload: getTikTokLinks() });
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
    const username = normalizeTikTokUsername(editValue);
    if (!username) {
      dispatch({
        type: "SET_EDIT_ERROR",
        payload: "Please enter a valid TikTok username or URL",
      });
      return;
    }
    updateTikTokLink(editingId, username);
    dispatch({ type: "FINISH_EDIT", payload: getTikTokLinks() });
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
    tiktokLinks.some((l) => l.twitchChannelId === channelId);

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
        className="ytlinker-manager tiktok-linker"
        role="dialog"
        aria-modal="true"
        aria-label="Link TikTok Accounts"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <h2>
          <FaTiktok
            style={{
              color: "var(--color-tiktok)",
              marginRight: "8px",
              verticalAlign: "middle",
            }}
          />
          Link TikTok Accounts
        </h2>
        <p className="ytlinker-subtitle">
          Link a TikTok account to a followed streamer to see their TikTok live
          chat
        </p>

        {ownChannel && (
          <div className="ytlinker-add-section">
            <div className="ytlinker-inputs">
              <div className="ytlinker-url-input">
                <label
                  className="ytlinker-label"
                  htmlFor="tiktok-linker-own-input"
                >
                  Your TikTok channel (@{ownChannel.name})
                </label>
                <input
                  id="tiktok-linker-own-input"
                  type="text"
                  placeholder="@yourusername or https://www.tiktok.com/@yourusername/live"
                  aria-label="Your TikTok username or URL"
                  value={ownTiktokInput}
                  onChange={(e) => {
                    dispatch({
                      type: "SET_OWN_TIKTOK_INPUT",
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
              disabled={!normalizeTikTokUsername(ownTiktokInput)}
            >
              <FaPlus /> Link your channel
            </button>
          </div>
        )}

        <div className="ytlinker-add-section">
          <div className="ytlinker-inputs">
            <LinkChannelPicker
              inputId="tiktok-linker-channel-search"
              label="Twitch Channel"
              searchQuery={searchQuery}
              onSearchQueryChange={(value) =>
                dispatch({ type: "SET_SEARCH_QUERY", payload: value })
              }
              channels={filteredChannels}
              emptyMessage={
                searchQuery
                  ? "No channels match your search"
                  : "All followed channels already have a TikTok link"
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
              <label className="ytlinker-label" htmlFor="tiktok-linker-input">
                TikTok Username or URL
              </label>
              <input
                id="tiktok-linker-input"
                type="text"
                placeholder="@username or https://www.tiktok.com/@username/live"
                aria-label="TikTok username or URL"
                value={tiktokInput}
                onChange={(e) => {
                  dispatch({
                    type: "SET_TIKTOK_INPUT",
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
            disabled={
              !selectedChannelId || !normalizeTikTokUsername(tiktokInput)
            }
          >
            <FaPlus /> Link
          </button>
        </div>

        <div className="ytlinker-items">
          {tiktokLinks.length === 0 ? (
            <p className="ytlinker-empty">No TikTok accounts linked yet</p>
          ) : (
            tiktokLinks.map((link) => {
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
                            aria-label="Edit TikTok username"
                            autoFocus
                          />
                          {editError && (
                            <div className="ytlinker-error">{editError}</div>
                          )}
                        </div>
                      ) : (
                        <a
                          href={tiktokProfileUrl(link.tiktokUsername)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ytlinker-item-url"
                        >
                          @{link.tiktokUsername}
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
                            handleEditStart(
                              link.twitchChannelId,
                              link.tiktokUsername,
                            )
                          }
                          title="Edit TikTok username"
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
                              ? "Deactivate TikTok link"
                              : "Activate TikTok link"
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
                          title="Remove TikTok link"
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
