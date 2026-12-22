// The fee receipt PDF (A5 landscape), in the school's receipt design: blue
// header with the logo, the receipt details, one line per fee, the total in
// words and how it was paid. Used by the parents' app and the website.
// Fonts are Noto Sans (it has the rupee sign) and Fredoka, both under the
// SIL Open Font License (assets/fonts).
const path = require("node:path");
const fs = require("node:fs");
const PDFDocument = require("pdfkit");

const SCHOOL = "Vellora English Medium School";
const ASSETS = path.join(__dirname, "assets");
const FONTS = {
  regular: path.join(ASSETS, "fonts", "NotoSans-Regular.ttf"),
  semibold: path.join(ASSETS, "fonts", "NotoSans-SemiBold.ttf"),
  bold: path.join(ASSETS, "fonts", "NotoSans-Bold.ttf"),
  display: path.join(ASSETS, "fonts", "Fredoka-SemiBold.ttf"),
};
const LOGO = path.join(ASSETS, "receipt-logo.png");

const BLUE = "#2F6CE5";
const YELLOW = "#F6C443";
const NAVY = "#1F2A5A";
const PINK = "#EC4B73";
const INK = "#1F2433";
const LABEL = "#4B5263";
const MUTED = "#6B7180";
const LINE = "#DFE3EE";
const STRIPE = "#F0F5FD";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (iso) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  return match ? `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}` : "-";
};
const money = (value) => Math.max(0, Math.round(Number(value) || 0));
const rupees = (value) => `₹ ${money(value).toLocaleString("en-IN")}`;

// "2026-2027", "2026-27" or the paid date -> "2026–27" (the year starts in June).
function session(receipt) {
  const match = /^(\d{4})\s*[-–]\s*(\d{2,4})$/.exec(String(receipt.academicYear || "").trim());
  if (match) return `${match[1]}–${match[2].slice(-2)}`;
  const date = /^(\d{4})-(\d{2})/.exec(String(receipt.paidDate || ""));
  if (!date) return "";
  const year = Number(date[1]) - (Number(date[2]) < 6 ? 1 : 0);
  return `${year}–${String(year + 1).slice(2)}`;
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve",
  "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
function belowHundred(n) {
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`;
}
function belowThousand(n) {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  return [hundreds ? `${ONES[hundreds]} Hundred` : "", rest ? belowHundred(rest) : ""].filter(Boolean).join(" ");
}
// Indian numbering: 1,25,000 -> "Rupees One Lakh Twenty Five Thousand Only".
function amountInWords(value) {
  let n = money(value);
  if (n === 0) return "Rupees Zero Only";
  const parts = [];
  const crore = Math.floor(n / 10000000);
  n %= 10000000;
  const lakh = Math.floor(n / 100000);
  n %= 100000;
  const thousand = Math.floor(n / 1000);
  n %= 1000;
  if (crore) parts.push(`${crore >= 100 ? belowThousand(crore) : belowHundred(crore)} Crore`);
  if (lakh) parts.push(`${belowHundred(lakh)} Lakh`);
  if (thousand) parts.push(`${belowHundred(thousand)} Thousand`);
  if (n) parts.push(belowThousand(n));
  return `Rupees ${parts.join(" ")} Only`;
}

// The boxes under "Paid by": Cash, GPay and PhonePe as on the printed form,
// plus the actual mode when it is none of them (UPI, Card, Cheque, ...).
function paymentBoxes(receipt) {
  const mode = String(receipt.paymentMode || "").trim();
  const hint = `${mode} ${receipt.transactionRef || ""} ${receipt.remarks || ""}`.toLowerCase();
  const boxes = [
    { label: "Cash", ticked: mode.toLowerCase() === "cash" },
    { label: "GPay", ticked: /gpay|google ?pay/.test(hint) },
    { label: "PhonePe", ticked: /phone ?pe/.test(hint) },
  ];
  if (mode && !boxes.some((box) => box.ticked)) boxes.push({ label: mode, ticked: true });
  return boxes;
}

// Writes one line of text that fits in width: a long value is made smaller
// (down to 75%) and then cut with "…", so it never wraps onto the next row.
function fitted(doc, value, x, y, { font, size, width, color, align = "left" }) {
  let text = String(value ?? "");
  let current = size;
  doc.font(font).fontSize(current);
  while (current > size * 0.75 && doc.widthOfString(text) > width) doc.fontSize((current -= 0.25));
  if (doc.widthOfString(text) > width) {
    while (text.length > 1 && doc.widthOfString(`${text}…`) > width) text = text.slice(0, -1);
    text = `${text.trimEnd()}…`;
  }
  // Keep the baseline where the full-size text would be.
  doc.fillColor(color).text(text, x, y + (size - current) * 0.8, { width: width + 2, align, lineBreak: false });
  return doc.widthOfString(text);
}

function feeReceipt(student, receipt, { copy = "Parent copy" } = {}) {
  return new Promise((resolve, reject) => {
    const number = String(receipt.receiptNumber || "");
    const doc = new PDFDocument({ size: "A5", layout: "landscape", margin: 0, info: { Title: `Fee receipt ${number}`.trim(), Author: SCHOOL } });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    for (const [name, file] of Object.entries(FONTS)) doc.registerFont(name, file);

    const card = { x: 14.5, y: 13.6, w: 567, h: 365 };
    const left = 30;
    const right = 565.7;
    const one = { lineBreak: false, ellipsis: true };

    // Card and header.
    doc.roundedRect(card.x, card.y, card.w, card.h, 12).fill("#FFFFFF");
    doc.save();
    doc.roundedRect(card.x, card.y, card.w, card.h, 12).clip();
    doc.rect(card.x, card.y, card.w, 78.6).fill(BLUE);
    doc.rect(card.x, card.y + 78.6, card.w, 4.1).fill(YELLOW);
    doc.restore();
    doc.roundedRect(card.x, card.y, card.w, card.h, 12).lineWidth(0.8).strokeColor(LINE).stroke();

    doc.roundedRect(left, 26, 54, 54, 9).fill("#FFFFFF");
    if (fs.existsSync(LOGO)) doc.image(LOGO, left + 4, 29, { fit: [46, 48], align: "center", valign: "center" });

    doc.fillColor("#FFFFFF").font("display").fontSize(16.5).text(SCHOOL, 96.3, 36, { width: 300, ...one });
    const year = session(receipt);
    if (year) doc.font("bold").fontSize(9).text(`Session ${year}`, 96.3, 57, { width: 300, ...one });

    doc.fillColor(YELLOW).font("display").fontSize(15).text("Fee receipt", 380, 34, { width: right - 380, align: "right", ...one });
    doc.font("display").fontSize(8);
    const pillWidth = doc.widthOfString(copy) + 22;
    doc.roundedRect(right - pillWidth, 57.5, pillWidth, 14.5, 7.25).fill("#FFFFFF");
    doc.fillColor(PINK).text(copy, right - pillWidth, 60.3, { width: pillWidth, align: "center", ...one });

    // Details: two columns of label / value rows.
    const parentName = String(student.parentName || "").trim() || "-";
    const phone = String(student.parentsMobile || receipt.parentsMobile || "").trim() || "-";
    const rows = [
      [["Receipt no.", number || "-"], ["Date", shortDate(receipt.paidDate)]],
      [["Student name", student.name || receipt.studentName || "-"], ["Class", student.className || receipt.className || "-"]],
      [["Parent's name", parentName], ["Phone", phone]],
    ];
    rows.forEach((pair, index) => {
      const top = 104 + index * 23.6;
      pair.forEach(([label, value], column) => {
        const x = column === 0 ? left : 309.4;
        const end = column === 0 ? 286.2 : right;
        doc.fillColor(LABEL).font("regular").fontSize(8.6).text(label, x, top + 1, { width: 76, ...one });
        fitted(doc, value, x + 78, top, { font: "bold", size: 9.5, width: end - x - 80, color: INK });
        doc.moveTo(x, top + 18.5).lineTo(end, top + 18.5).lineWidth(0.8).strokeColor(LINE).stroke();
      });
    });

    // Particulars: a header, the fee paid and one empty striped line.
    const colNo = 65.9;
    const colAmount = 469.4;
    const headTop = 181.3;
    const headHeight = 25.5;
    doc.roundedRect(left, headTop, right - left, headHeight, 6).fill(NAVY);
    doc.rect(left, headTop + 10, right - left, headHeight - 10).fill(NAVY);
    doc.fillColor("#FFFFFF").font("bold").fontSize(9.5);
    doc.text("No.", left, headTop + 7, { width: colNo - left, align: "center", ...one });
    doc.text("Particulars", colNo + 8.2, headTop + 7, { width: 380, ...one });
    doc.text("Amount", colAmount, headTop + 7, { width: right - colAmount - 8.2, align: "right", ...one });
    doc.moveTo(colNo, headTop).lineTo(colNo, headTop + headHeight).moveTo(colAmount, headTop).lineTo(colAmount, headTop + headHeight)
      .lineWidth(0.8).strokeColor("#3A4573").stroke();

    const rowTop = headTop + headHeight;
    const rowHeight = 22.7;
    doc.rect(left, rowTop + rowHeight, right - left, rowHeight).fill(STRIPE);
    doc.fillColor(INK).font("regular").fontSize(9.5);
    doc.text("1", left + 8, rowTop + 6, { width: 20, ...one });
    fitted(doc, receipt.slotName || receipt.slotKey || "School fees", colNo + 8.2, rowTop + 6, { font: "regular", size: 9.5, width: colAmount - colNo - 18, color: INK });
    doc.font("regular").fontSize(9.5);
    doc.text(rupees(receipt.amountPaid), colAmount, rowTop + 6, { width: right - colAmount - 8.2, align: "right", ...one });
    doc.moveTo(colNo, rowTop).lineTo(colNo, rowTop + 2 * rowHeight).moveTo(colAmount, rowTop).lineTo(colAmount, rowTop + 2 * rowHeight)
      .lineWidth(0.8).strokeColor("#D5DCE8").stroke();

    // Total.
    const totalTop = 256.7;
    const totalHeight = 25.9;
    doc.roundedRect(left, totalTop, right - left, totalHeight, 7).fill(PINK);
    doc.moveTo(colNo, totalTop).lineTo(colNo, totalTop + totalHeight).moveTo(colAmount, totalTop).lineTo(colAmount, totalTop + totalHeight)
      .lineWidth(0.8).strokeColor("#F27D99").stroke();
    doc.fillColor("#FFFFFF").font("display").fontSize(11.8).text("Total received", colNo + 8.2, totalTop + 6, { width: 300, ...one });
    doc.font("bold").fontSize(11.8).text(rupees(receipt.amountPaid), colAmount, totalTop + 5.5, { width: right - colAmount - 8.2, align: "right", ...one });

    // In words, and how it was paid.
    const dotted = (y) => doc.moveTo(left, y).lineTo(right, y).lineWidth(0.6).dash(1, { space: 2 }).strokeColor("#C9CEDA").stroke().undash();
    doc.fillColor(LABEL).font("regular").fontSize(8.6).text("In words", left, 290.5, { width: 50, ...one });
    fitted(doc, amountInWords(receipt.amountPaid), 81.8, 289.5, { font: "semibold", size: 9.5, width: right - 83.8, color: INK });
    dotted(305.8);

    doc.fillColor(LABEL).font("regular").fontSize(8.6).text("Paid by", left, 313.5, { width: 50, ...one });
    let x = 81.8;
    for (const box of paymentBoxes(receipt)) {
      doc.roundedRect(x, 313.8, 9.6, 9.6, 2.4).lineWidth(0.9).strokeColor(NAVY);
      if (box.ticked) {
        doc.fillAndStroke(NAVY, NAVY);
        doc.moveTo(x + 2.2, 318.8).lineTo(x + 4.2, 320.9).lineTo(x + 7.6, 316.3).lineWidth(1.3).strokeColor("#FFFFFF").stroke();
      } else {
        doc.stroke();
      }
      doc.fillColor(INK).font("bold").fontSize(9.5).text(box.label, x + 15, 312.5, one);
      x += 15 + doc.widthOfString(box.label) + 12;
    }
    doc.fillColor(LABEL).font("regular").fontSize(8.6).text("Ref. no.", x + 2, 313.5, one);
    const refX = x + 2 + doc.widthOfString("Ref. no.") + 8;
    const ref = String(receipt.transactionRef || "").trim();
    if (ref) fitted(doc, ref, refX, 312.5, { font: "bold", size: 9.5, width: Math.max(20, right - refX - 2), color: INK });
    dotted(328.5);

    // Footer.
    doc.fillColor(LABEL).font("bold").fontSize(9).text("Received with thanks.", left, 344, one);
    doc.fillColor(MUTED).font("regular").fontSize(6.3).text("Computer-generated receipt from the school app.", left, 358, one);
    doc.moveTo(435.3, 351.3).lineTo(right, 351.3).lineWidth(0.8).strokeColor(NAVY).stroke();
    doc.fillColor(LABEL).font("semibold").fontSize(8.6).text("Authorised signatory", 435.3, 355.5, { width: right - 435.3 - 13, align: "center", ...one });

    doc.end();
  });
}

module.exports = { feeReceipt, amountInWords, paymentBoxes, session };
