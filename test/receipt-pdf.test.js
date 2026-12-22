const test = require("node:test");
const assert = require("node:assert/strict");
const { feeReceipt, amountInWords, paymentBoxes, session } = require("../receipt-pdf");

test("amounts are written in words in the Indian system", () => {
  assert.equal(amountInWords(18000), "Rupees Eighteen Thousand Only");
  assert.equal(amountInWords(125050), "Rupees One Lakh Twenty Five Thousand Fifty Only");
  assert.equal(amountInWords(105), "Rupees One Hundred Five Only");
  assert.equal(amountInWords(43215678), "Rupees Four Crore Thirty Two Lakh Fifteen Thousand Six Hundred Seventy Eight Only");
  assert.equal(amountInWords(0), "Rupees Zero Only");
});

test("the paid-by boxes tick the payment mode", () => {
  const ticked = (receipt) => paymentBoxes(receipt).filter((box) => box.ticked).map((box) => box.label);
  assert.deepEqual(ticked({ paymentMode: "Cash" }), ["Cash"]);
  assert.deepEqual(ticked({ paymentMode: "UPI", transactionRef: "PhonePe 1234" }), ["PhonePe"]);
  assert.deepEqual(ticked({ paymentMode: "UPI" }), ["UPI"]);
  assert.deepEqual(ticked({ paymentMode: "Cheque" }), ["Cheque"]);
  assert.equal(paymentBoxes({ paymentMode: "Cheque" }).length, 4);
});

test("the session comes from the academic year or the paid date", () => {
  assert.equal(session({ academicYear: "2026-2027" }), "2026–27");
  assert.equal(session({ paidDate: "2027-03-10" }), "2026–27");
  assert.equal(session({ paidDate: "2027-06-10" }), "2027–28");
});

test("a fee receipt is an A5 landscape PDF", async () => {
  const buffer = await feeReceipt(
    { name: "Parth Jadhav", className: "Nursery", parentName: "Siddheshwar Jadhav", parentsMobile: "9325252922" },
    { receiptNumber: "VEL-2026-1001", paidDate: "2026-12-13", slotName: "Term 1 Tuition", amountPaid: 18000, paymentMode: "Cash", academicYear: "2026-2027" }
  );
  const text = buffer.toString("latin1");
  assert.ok(text.startsWith("%PDF-"));
  assert.match(text, /\/MediaBox \[0 0 595\.28 419\.53\]/);
  assert.match(text, /NotoSans-Bold/);
});
