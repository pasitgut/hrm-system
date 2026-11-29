// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { DatePickerField } from "@/components/ui/date-picker-field";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("DatePickerField", () => {
  it("allows picking real day, month, and year for birth date via month/year selects without closing the popover", () => {
    const onChange = vi.fn();
    render(<DatePickerField label="วันเกิด" value="" max="2026-11-28" onChange={onChange} />);

    fireEvent.click(screen.getByRole("button", { name: /วันเกิด/ }));

    const monthSelect = screen.getByRole("combobox", { name: "เลือกเดือน" });
    const yearSelect = screen.getByRole("combobox", { name: "เลือกปี" });

    fireEvent.change(yearSelect, { target: { value: "1995" } });
    fireEvent.change(monthSelect, { target: { value: "3" } });

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(yearSelect).toHaveValue("1995");
    expect(monthSelect).toHaveValue("3");

    fireEvent.click(screen.getByRole("button", { name: /15 มีนาคม 2538/ }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].toString()).toBe("1995-03-15");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("supports typing Buddhist Era (ว/ด/ป) and Gregorian dates directly", () => {
    const onChange = vi.fn();
    render(<DatePickerField label="วันเกิด" value="" max="2026-11-28" onChange={onChange} />);

    fireEvent.click(screen.getByRole("button", { name: /วันเกิด/ }));
    const manualInput = screen.getByRole("textbox", { name: "กรอกวันที่ (ว/ด/ป)" });

    fireEvent.change(manualInput, { target: { value: "15/03/2538" } });
    fireEvent.click(screen.getByRole("button", { name: "ตกลง" }));

    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ year: 1995, month: 3, day: 15 }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /วันเกิด/ }));
    const manualInputReopened = screen.getByRole("textbox", { name: "กรอกวันที่ (ว/ด/ป)" });
    fireEvent.change(manualInputReopened, { target: { value: "05/12/1990" } });
    fireEvent.keyDown(manualInputReopened, { key: "Enter" });

    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ year: 1990, month: 12, day: 5 }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows an inline alert and rejects impossible calendar dates or dates beyond max", () => {
    const onChange = vi.fn();
    render(<DatePickerField label="วันเกิด" value="" max="2026-11-28" onChange={onChange} />);

    fireEvent.click(screen.getByRole("button", { name: /วันเกิด/ }));
    const manualInput = screen.getByRole("textbox", { name: "กรอกวันที่ (ว/ด/ป)" });

    fireEvent.change(manualInput, { target: { value: "31/02/2538" } });
    fireEvent.click(screen.getByRole("button", { name: "ตกลง" }));

    expect(screen.getByRole("alert")).toHaveTextContent("รูปแบบวันที่ไม่ถูกต้อง เช่น 15/03/2538");
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.change(manualInput, { target: { value: "01/01/2570" } });
    fireEvent.click(screen.getByRole("button", { name: "ตกลง" }));

    expect(screen.getByRole("alert")).toHaveTextContent("วันที่อยู่นอกช่วงที่เลือกได้");
    expect(onChange).not.toHaveBeenCalled();
  });
});
