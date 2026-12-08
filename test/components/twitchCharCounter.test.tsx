import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import TwitchCharCounter from "../../src/components/chat/shared/TwitchCharCounter";

describe("TwitchCharCounter", () => {
  it("stays hidden well below the limit", () => {
    const { container } = render(<TwitchCharCounter length={399} />);

    expect(container).toBeEmptyDOMElement();
  });

  it("shows the count as the message approaches the limit", () => {
    render(<TwitchCharCounter length={400} />);

    expect(screen.getByText("400/500")).toBeInTheDocument();
  });

  it("warns during the last 25 characters", () => {
    render(<TwitchCharCounter length={480} />);

    expect(screen.getByText("480/500")).toHaveClass("near-limit");
  });

  it("flags messages over the limit", () => {
    render(<TwitchCharCounter length={505} />);

    expect(screen.getByText("505/500")).toHaveClass("over-limit");
  });
});
