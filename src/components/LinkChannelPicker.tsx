export interface LinkChannelOption {
  id: string;
  name: string;
  displayName: string;
  profileImageUrl?: string;
}

interface LinkChannelPickerProps {
  inputId: string;
  label: string;
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  channels: LinkChannelOption[];
  emptyMessage: string;
  selectedChannelId: string;
  selectedDisplay?: string;
  onSelect: (channel: LinkChannelOption) => void;
}

export default function LinkChannelPicker({
  inputId,
  label,
  searchQuery,
  onSearchQueryChange,
  channels,
  emptyMessage,
  selectedChannelId,
  selectedDisplay,
  onSelect,
}: LinkChannelPickerProps) {
  return (
    <div className="ytlinker-channel-select">
      <label className="ytlinker-label" htmlFor={inputId}>
        {label}
      </label>
      <input
        id={inputId}
        type="text"
        placeholder="Search followed channels..."
        aria-label="Search followed channels"
        value={searchQuery}
        onChange={(e) => onSearchQueryChange(e.target.value)}
        className="ytlinker-search"
      />
      <div className="ytlinker-dropdown">
        {channels.length === 0 ? (
          <div className="ytlinker-no-channels">{emptyMessage}</div>
        ) : (
          channels.map((channel) => (
            <button
              type="button"
              key={channel.id}
              className="ytlinker-channel-item"
              onClick={() => onSelect(channel)}
            >
              {channel.profileImageUrl && (
                <img
                  src={channel.profileImageUrl}
                  alt=""
                  className="item-avatar"
                />
              )}
              <div className="ytlinker-channel-info">
                <div className="ytlinker-channel-display-name">
                  {channel.displayName}
                </div>
                <div className="ytlinker-channel-username">
                  @{channel.name}
                </div>
              </div>
            </button>
          ))
        )}
      </div>
      {selectedChannelId && (
        <div className="ytlinker-selected-display">✓ {selectedDisplay}</div>
      )}
    </div>
  );
}
