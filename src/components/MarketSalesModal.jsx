import React, { useEffect, useMemo, useState } from "react";

const STORAGE_KEY = "penthum_market_sales_draft_v1";

export default function MarketSalesModal({
  isOpen,
  onClose,
  catalogItems = [],
  onSubmitMarketOrder,
}) {
  const [phase, setPhase] = useState("prep"); // "prep" | "close"
  const [marketName, setMarketName] = useState("ตลาด");
  const [rows, setRows] = useState([]);
  const [cashAmount, setCashAmount] = useState("");
  const [transferAmount, setTransferAmount] = useState("");
  const [diffAmount, setDiffAmount] = useState("");
  const [diffType, setDiffType] = useState("marketing"); // "marketing" | "damage"
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  // โหลดรายการเริ่มต้นจาก catalog และทับด้วย draft ล่าสุดใน localStorage ถ้ามี
  useEffect(() => {
    if (!isOpen) return;

    let saved = null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) saved = JSON.parse(raw);
    } catch {
      saved = null;
    }

    const baseRows = (catalogItems || []).map((item, idx) => {
      const id = item.id ?? item.sku ?? item.name ?? `item-${idx}`;
      const name = item.name ?? item.product_name ?? `สินค้า ${idx + 1}`;
      const price = Number(item.price ?? item.unit_price ?? 0) || 0;
      const savedRow = saved?.rows?.find((r) => r.id === id);

      return {
        id,
        sku: item.sku ?? "",
        name,
        price,
        selected: savedRow ? Boolean(savedRow.selected) : true,
        plannedQty: savedRow ? Number(savedRow.plannedQty) || 0 : 0,
        remainingQty: savedRow ? Number(savedRow.remainingQty) || 0 : 0,
      };
    });

    setRows(baseRows);
    if (saved?.marketName) setMarketName(saved.marketName);
    if (saved?.diffType === "damage" || saved?.diffType === "marketing") {
      setDiffType(saved.diffType);
    }
    setCashAmount("");
    setTransferAmount("");
    setDiffAmount("");
    setNote("");
    setPhase("prep");
  }, [isOpen, catalogItems]);

  // บันทึกรายการและจำนวนที่เลือกล่าสุดไว้ใช้รอบถัดไป
  useEffect(() => {
    if (!isOpen || rows.length === 0) return;
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          marketName,
          diffType,
          rows: rows.map(({ id, selected, plannedQty, remainingQty }) => ({
            id,
            selected,
            plannedQty,
            remainingQty,
          })),
        })
      );
    } catch {
      // ข้ามหาก storage เต็มหรือถูกบล็อก
    }
  }, [isOpen, rows, marketName, diffType]);

  const activeRows = useMemo(() => rows.filter((r) => r.selected), [rows]);

  const summary = useMemo(() => {
    let expectedTotal = 0;
    const items = activeRows.map((r) => {
      const planned = Math.max(0, Number(r.plannedQty) || 0);
      const remaining = Math.min(planned, Math.max(0, Number(r.remainingQty) || 0));
      const soldQty = Math.max(0, planned - remaining);
      const lineTotal = soldQty * r.price;
      expectedTotal += lineTotal;
      return { ...r, planned, remaining, soldQty, lineTotal };
    });

    const cash = Math.max(0, Number(cashAmount) || 0);
    const transfer = Math.max(0, Number(transferAmount) || 0);
    const receivedTotal = cash + transfer;
    const diff = Number(diffAmount) || 0;
    // ยอดเทียบผลต่าง: เงินที่รับได้ + ผลต่าง เทียบกับยอดที่ควรได้
    const variance = receivedTotal + diff - expectedTotal;

    return { items, expectedTotal, cash, transfer, receivedTotal, diff, variance };
  }, [activeRows, cashAmount, transferAmount, diffAmount]);

  if (!isOpen) return null;

  const updateRow = (id, patch) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const handleSaveOrder = async () => {
    if (saving || !onSubmitMarketOrder) return;
    setSaving(true);
    try {
      const diffLabel = diffType === "damage" ? "ผลต่างจากการเสียหาย" : "ผลต่างจากการตลาด";
      const detailLines = summary.items
        .filter((i) => i.planned > 0 || i.soldQty > 0)
        .map(
          (i) =>
            `${i.name}: ไป ${i.planned} เหลือ ${i.remaining} ขาย ${i.soldQty} × ${i.price} = ${i.lineTotal}`
        );

      const composedNote = [
        `[ตลาด] ${marketName || "ตลาด"}`,
        `ยอดควรได้ ${summary.expectedTotal.toLocaleString()} บาท`,
        `${diffLabel}: ${summary.diff.toLocaleString()} บาท`,
        detailLines.join(" | "),
        note.trim(),
      ]
        .filter(Boolean)
        .join(" / ");

      await onSubmitMarketOrder({
        customer_type: "ตลาด",
        customer_name: marketName || "ตลาด",
        cash_amount: summary.cash,
        transfer_amount: summary.transfer,
        total_amount: summary.receivedTotal,
        expected_amount: summary.expectedTotal,
        diff_amount: summary.diff,
        diff_type: diffType,
        note: composedNote,
        items: summary.items.map((i) => ({
          product_id: i.id,
          sku: i.sku,
          name: i.name,
          unit_price: i.price,
          planned_qty: i.planned,
          remaining_qty: i.remaining,
          qty: i.soldQty,
          line_total: i.lineTotal,
        })),
      });

      // ล้างจำนวนเหลือ/เงินของรอบนี้ แต่คงรายการและจำนวนที่ไปขายล่าสุดไว้
      setRows((prev) => prev.map((r) => ({ ...r, remainingQty: 0 })));
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">บันทึกยอดขาย (ลูกค้าตลาด)</h2>
            <p className="text-xs text-slate-500">
              {phase === "prep"
                ? "ขั้นตอน 1: เลือกสินค้าและจำนวนที่จะไปขาย (ยังไม่บันทึกลงระบบ)"
                : "ขั้นตอน 2: กรอกยอดเหลือ เงินสด เงินโอน และผลต่าง เพื่อปิดเป็น 1 คำสั่งซื้อ"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            ปิด
          </button>
        </div>

        <div className="flex items-center gap-2 border-b bg-slate-50 px-4 py-2 text-sm">
          <button
            type="button"
            onClick={() => setPhase("prep")}
            className={`rounded-lg px-3 py-1.5 font-medium ${
              phase === "prep" ? "bg-emerald-700 text-white" : "bg-white text-slate-700 border"
            }`}
          >
            1. เตรียมของไปขาย
          </button>
          <button
            type="button"
            onClick={() => setPhase("close")}
            className={`rounded-lg px-3 py-1.5 font-medium ${
              phase === "close" ? "bg-emerald-700 text-white" : "bg-white text-slate-700 border"
            }`}
          >
            2. จบตลาด / ปิดยอด
          </button>
          <input
            type="text"
            value={marketName}
            onChange={(e) => setMarketName(e.target.value)}
            placeholder="ชื่อตลาด เช่น ตลาดนัดเช้า"
            className="ml-auto w-48 rounded-lg border bg-white px-3 py-1.5 text-sm"
          />
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b bg-slate-100 text-left text-slate-700">
                <th className="p-2 w-10">เลือก</th>
                <th className="p-2">สินค้า</th>
                <th className="p-2 text-right w-24">ราคา</th>
                <th className="p-2 text-right w-28">ไปขาย</th>
                {phase === "close" && (
                  <>
                    <th className="p-2 text-right w-28">เหลือ</th>
                    <th className="p-2 text-right w-24">ขายได้</th>
                    <th className="p-2 text-right w-28">ยอดควรได้</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const planned = Math.max(0, Number(r.plannedQty) || 0);
                const remaining = Math.min(planned, Math.max(0, Number(r.remainingQty) || 0));
                const soldQty = r.selected ? Math.max(0, planned - remaining) : 0;
                const lineTotal = soldQty * r.price;

                return (
                  <tr key={r.id} className="border-b">
                    <td className="p-2">
                      <input
                        type="checkbox"
                        checked={r.selected}
                        onChange={(e) => updateRow(r.id, { selected: e.target.checked })}
                      />
                    </td>
                    <td className="p-2 font-medium text-slate-800">{r.name}</td>
                    <td className="p-2 text-right text-slate-600">{r.price.toLocaleString()}</td>
                    <td className="p-2 text-right">
                      <input
                        type="number"
                        min="0"
                        disabled={!r.selected}
                        value={r.plannedQty}
                        onChange={(e) => updateRow(r.id, { plannedQty: e.target.value })}
                        className="w-24 rounded border px-2 py-1 text-right disabled:bg-slate-100"
                      />
                    </td>
                    {phase === "close" && (
                      <>
                        <td className="p-2 text-right">
                          <input
                            type="number"
                            min="0"
                            max={planned}
                            disabled={!r.selected}
                            value={r.remainingQty}
                            onChange={(e) => updateRow(r.id, { remainingQty: e.target.value })}
                            className="w-24 rounded border px-2 py-1 text-right disabled:bg-slate-100"
                          />
                        </td>
                        <td className="p-2 text-right font-semibold">{soldQty}</td>
                        <td className="p-2 text-right font-semibold text-emerald-700">
                          {lineTotal.toLocaleString()}
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>

          {phase === "close" && (
            <div className="mt-4 grid grid-cols-1 gap-3 rounded-xl border bg-slate-50 p-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-600">ยอดเงินสด (บาท)</label>
                <input
                  type="number"
                  min="0"
                  value={cashAmount}
                  onChange={(e) => setCashAmount(e.target.value)}
                  className="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-right"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">ยอดเงินโอน (บาท)</label>
                <input
                  type="number"
                  min="0"
                  value={transferAmount}
                  onChange={(e) => setTransferAmount(e.target.value)}
                  className="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-right"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600">
                  จำนวนผลต่าง (บาท)
                </label>
                <input
                  type="number"
                  value={diffAmount}
                  onChange={(e) => setDiffAmount(e.target.value)}
                  placeholder="0"
                  className="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-right"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">ประเภทผลต่าง</label>
                <select
                  value={diffType}
                  onChange={(e) => setDiffType(e.target.value)}
                  className="mt-1 w-full rounded-lg border bg-white px-3 py-2"
                >
                  <option value="marketing">จากการตลาด (ค่าเริ่มต้น)</option>
                  <option value="damage">จากการเสียหาย</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600">หมายเหตุเพิ่มเติม</label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="mt-1 w-full rounded-lg border bg-white px-3 py-2"
                />
              </div>

              <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm">
                <div>
                  ยอดขายที่ควรได้รับ: <strong>{summary.expectedTotal.toLocaleString()}</strong> บาท
                </div>
                <div>
                  เงินรวม (สด+โอน): <strong>{summary.receivedTotal.toLocaleString()}</strong> บาท
                </div>
                <div
                  className={
                    summary.variance === 0 ? "text-emerald-700 font-semibold" : "text-amber-700 font-semibold"
                  }
                >
                  ส่วนต่างเทียบยอดควรได้: {summary.variance >= 0 ? "+" : ""}
                  {summary.variance.toLocaleString()} บาท
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t px-4 py-3">
          {phase === "prep" ? (
            <button
              type="button"
              onClick={() => setPhase("close")}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              ไปหน้าจบตลาด / ปิดยอด
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveOrder}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {saving ? "กำลังบันทึก..." : "บันทึกเป็น 1 รายการคำสั่งซื้อ"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}