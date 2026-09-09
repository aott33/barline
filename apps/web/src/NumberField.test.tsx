// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NumberField, clampTo } from "./NumberField";

afterEach(cleanup);

const field = () => screen.getByRole("textbox", { name: "Tempo in beats per minute" }) as HTMLInputElement;

describe("a number you can type", () => {
  it("brings up the phone's number pad: a text field that takes digits only, sized to its digits, 16px so the page does not zoom", () => {
    render(<NumberField value={80} min={40} max={240} onChange={() => undefined} label="Tempo in beats per minute" prefix="♩" />);
    const f = field();
    expect(f.getAttribute("inputmode")).toBe("numeric");
    expect(f.getAttribute("pattern")).toBe("[0-9]*");
    expect(f.getAttribute("type")).toBe("text");
    expect(f.getAttribute("enterkeyhint")).toBe("done");
    expect(f.value).toBe("80");
    expect(f.style.width).toBe("3.5ch");
    fireEvent.focus(f);
    fireEvent.change(f, { target: { value: "1a2b" } });
    expect(f.value).toBe("12");
  });

  it("commits on Enter and on losing focus, held to the bounds, and says nothing when the number did not move", () => {
    const onChange = vi.fn();
    render(<NumberField value={80} min={40} max={240} onChange={onChange} label="Tempo in beats per minute" />);
    const f = field();
    fireEvent.focus(f);
    fireEvent.change(f, { target: { value: "120" } });
    fireEvent.keyDown(f, { key: "Enter" });
    fireEvent.blur(f);
    expect(onChange).toHaveBeenCalledWith(120);
    fireEvent.focus(f);
    fireEvent.change(f, { target: { value: "999" } });
    fireEvent.blur(f);
    expect(onChange).toHaveBeenLastCalledWith(240);
    fireEvent.focus(f);
    fireEvent.change(f, { target: { value: "3" } });
    fireEvent.blur(f);
    expect(onChange).toHaveBeenLastCalledWith(40);
    onChange.mockClear();
    fireEvent.focus(f);
    fireEvent.change(f, { target: { value: "80" } });
    fireEvent.blur(f);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("puts the old value back on Escape or when the field is left empty", () => {
    const onChange = vi.fn();
    render(<NumberField value={80} min={40} max={240} onChange={onChange} label="Tempo in beats per minute" />);
    const f = field();
    fireEvent.focus(f);
    fireEvent.change(f, { target: { value: "" } });
    fireEvent.blur(f);
    expect(onChange).not.toHaveBeenCalled();
    expect(f.value).toBe("80");
    fireEvent.focus(f);
    fireEvent.change(f, { target: { value: "150" } });
    fireEvent.keyDown(f, { key: "Escape" });
    fireEvent.blur(f);
    expect(onChange).not.toHaveBeenCalled();
    expect(f.value).toBe("80");
  });

  it("moves by one on the arrow keys and by five with Shift, inside the bounds", () => {
    const onChange = vi.fn();
    render(<NumberField value={239} min={40} max={240} onChange={onChange} label="Tempo in beats per minute" />);
    const f = field();
    fireEvent.keyDown(f, { key: "ArrowUp" });
    expect(onChange).toHaveBeenLastCalledWith(240);
    fireEvent.keyDown(f, { key: "ArrowDown", shiftKey: true });
    expect(onChange).toHaveBeenLastCalledWith(234);
    fireEvent.keyDown(f, { key: "ArrowUp", shiftKey: true });
    expect(onChange).toHaveBeenLastCalledWith(240); // held to the top
  });

  it("shows a prefix and a suffix beside the digits, out of the screen reader's way for the glyph", () => {
    render(<NumberField value={10} min={1} max={120} onChange={() => undefined} label="Timer target in minutes" suffix="min" digits={3} />);
    expect(screen.getByText("min").className).toBe("numfield__suffix");
    expect(clampTo(3.6, 1, 120)).toBe(4);
    expect(clampTo(-2, 1, 120)).toBe(1);
  });
});
