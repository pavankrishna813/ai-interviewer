import { jsPDF } from "jspdf";
import { createLogger } from "@/lib/logger";
import { isS3Configured, uploadToS3 } from "@/lib/s3";

const log = createLogger("lib/report-pdf");

// Official Troven Brand Palette (lightened Troven Blue palette)
const TROVEN_BLUE: [number, number, number] = [47, 111, 228]; // #2F6FE4 Soft Troven Medium
const TROVEN_BLUE_ACCENT: [number, number, number] = [59, 130, 246]; // #3B82F6 Troven Primary
const TROVEN_BLUE_DARK: [number, number, number] = [37, 99, 235]; // #2563EB Troven Hover
const TROVEN_BLUE_LIGHT: [number, number, number] = [238, 244, 255]; // #EEF4FF Soft Ice
const TROVEN_TEXT_PRIMARY: [number, number, number] = [15, 23, 42]; // #0F172A
const TROVEN_TEXT_SECONDARY: [number, number, number] = [51, 65, 85]; // #334155
const TROVEN_TEXT_MUTED: [number, number, number] = [100, 116, 139]; // #64748B
const TROVEN_BORDER: [number, number, number] = [222, 232, 250]; // #DEE8FA
const TROVEN_SURFACE: [number, number, number] = [248, 250, 254]; // #F8FAFE
const TROVEN_PASS_BG: [number, number, number] = [236, 253, 245]; // #ECFDF5
const TROVEN_PASS_FG: [number, number, number] = [5, 150, 105]; // #059669
const TROVEN_FAIL_BG: [number, number, number] = [254, 242, 242]; // #FEF2F2
const TROVEN_FAIL_FG: [number, number, number] = [225, 29, 72]; // #E11D48

export interface QuestionEvalItem {
  question?: string;
  score?: number | string | null;
  status?: string;
  evidence?: string;
  evaluation?: string;
  highlights?: string[];
  improvements?: string[];
}

export interface CriteriaEvalItem {
  name?: string;
  category?: string;
  score?: number | string | null;
  weight?: number;
  evidence?: string;
  evaluation?: string;
  reasoning?: string;
}

export interface MessageItem {
  role?: string;
  content?: string;
  timestamp?: string;
}

export interface ReportData {
  sessionId: string;
  interviewId: string;
  interviewTitle: string;
  candidateName: string;
  candidateEmail: string;
  candidateImageUrl?: string | null;
  completedAt?: string | Date | null;
  durationSeconds?: number | null;
  overallScore?: number | null;
  summary?: string | null;
  themes?: string[] | null;
  keyInsights?: string[] | null;
  strengths?: string[] | null;
  improvements?: string[] | null;
  questionEvaluations?: QuestionEvalItem[] | null;
  criteriaEvaluations?: CriteriaEvalItem[] | null;
  messages?: MessageItem[] | null;
}

interface EmbeddedImage {
  dataUri: string;
  format: "JPEG" | "PNG";
}

async function fetchCandidateImage(imageUrl?: string | null): Promise<EmbeddedImage | null> {
  if (!imageUrl || typeof imageUrl !== "string" || !imageUrl.startsWith("http")) {
    return null;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(imageUrl, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;

    const arrBuf = await res.arrayBuffer();
    const buf = Buffer.from(arrBuf);
    if (buf.length < 16) return null;

    const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    const isJpeg = buf[0] === 0xff && buf[1] === 0xd8;
    if (!isPng && !isJpeg) return null;

    const format = isPng ? "PNG" : "JPEG";
    const mime = isPng ? "image/png" : "image/jpeg";
    return {
      dataUri: `data:${mime};base64,${buf.toString("base64")}`,
      format,
    };
  } catch (err) {
    log.warn("Could not fetch candidate verification image for PDF:", err);
    return null;
  }
}

function partitionInsights(
  strengths?: string[] | null,
  improvements?: string[] | null,
  keyInsights?: string[] | null,
): { verifiedStrengths: string[]; areasToImprove: string[] } {
  const sList = (strengths ?? []).map((s) => String(s).trim()).filter(Boolean);
  const iList = (improvements ?? []).map((i) => String(i).trim()).filter(Boolean);

  if (sList.length > 0 || iList.length > 0) {
    // Filter out misclassified improvement statements if caller passed keyInsights as strengths
    const negMarkers = [
      "need for improvement",
      "needs improvement",
      "struggled",
      "lack of",
      "lacked",
      "insufficient",
      "unable to",
      "weak ",
      "weakness",
      "could not",
      "did not provide",
    ];
    const cleanStrengths: string[] = [];
    for (const item of sList) {
      if (negMarkers.some((m) => item.toLowerCase().includes(m))) {
        if (!iList.includes(item)) iList.push(item);
      } else {
        cleanStrengths.push(item);
      }
    }
    return { verifiedStrengths: cleanStrengths, areasToImprove: iList };
  }

  const derivedStrengths: string[] = [];
  const derivedImprovements: string[] = [];
  const negMarkers = [
    "need for improvement",
    "needs improvement",
    "struggled",
    "lack of",
    "lacked",
    "insufficient",
    "unable to",
    "weak ",
    "weakness",
    "could not",
    "did not provide",
  ];
  for (const raw of keyInsights ?? []) {
    const item = String(raw).trim();
    if (!item) continue;
    if (negMarkers.some((m) => item.toLowerCase().includes(m))) {
      derivedImprovements.push(item);
    } else {
      derivedStrengths.push(item);
    }
  }
  return { verifiedStrengths: derivedStrengths, areasToImprove: derivedImprovements };
}

export async function generateReportPdfBuffer(data: ReportData): Promise<Buffer> {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;
  let y = margin;

  const candidatePhoto = await fetchCandidateImage(data.candidateImageUrl);

  const drawPageHeader = () => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...TROVEN_BLUE);
    doc.text("TROVEN AI INTERVIEW SCORECARD", margin, 10);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...TROVEN_TEXT_MUTED);
    const titleStr = data.interviewTitle || "AI Interview";
    doc.text(titleStr, pageWidth - margin - doc.getTextWidth(titleStr), 10);
    doc.setDrawColor(...TROVEN_BLUE_LIGHT);
    doc.setLineWidth(0.4);
    doc.line(margin, 12, pageWidth - margin, 12);
  };

  const checkPageBreak = (neededHeight: number) => {
    if (y + neededHeight > pageHeight - 18) {
      doc.addPage();
      y = 17;
      drawPageHeader();
    }
  };

  // ── 1. TROVEN BRANDED HEADER BANNER ─────────────────────────────────
  const bannerHeight = 42;
  doc.setFillColor(...TROVEN_BLUE);
  doc.roundedRect(margin, y, contentWidth, bannerHeight, 3.5, 3.5, "F");

  // Top light accent strip
  doc.setFillColor(...TROVEN_BLUE_ACCENT);
  doc.roundedRect(margin, y, contentWidth, 4, 3.5, 3.5, "F");
  doc.rect(margin, y + 2, contentWidth, 2, "F");

  // Optional start-of-interview verification photo card on left of header
  let textStartX = margin + 7;
  if (candidatePhoto) {
    const picSize = 26;
    const picX = margin + 6;
    const picY = y + 8;
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(picX - 0.8, picY - 0.8, picSize + 1.6, picSize + 1.6, 2, 2, "F");
    try {
      doc.addImage(candidatePhoto.dataUri, candidatePhoto.format, picX, picY, picSize, picSize, undefined, "FAST");
      textStartX = picX + picSize + 6;
    } catch {
      textStartX = margin + 7;
    }
  }

  // Right side of banner: Date, Duration & Verified Badge (reserve right width cleanly)
  const dateStr = data.completedAt
    ? new Date(data.completedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
    : new Date().toLocaleDateString("en-US");
  const durationMin = data.durationSeconds ? Math.round(data.durationSeconds / 60) : null;
  const durationStr = durationMin ? `${durationMin} mins` : "Completed";

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  const rightMeta = `${dateStr}  |  ${durationStr}`;
  const rightMetaW = doc.getTextWidth(rightMeta);
  doc.text(rightMeta, pageWidth - margin - 7 - rightMetaW, y + 12.5);

  const badgeText = "VERIFIED SESSION";
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  const badgeTextW = doc.getTextWidth(badgeText);
  const badgeW = badgeTextW + 9;
  const badgeX = pageWidth - margin - 7 - badgeW;
  doc.setFillColor(...TROVEN_BLUE_LIGHT);
  doc.roundedRect(badgeX, y + 21.5, badgeW, 7.5, 2, 2, "F");
  doc.setTextColor(...TROVEN_BLUE_DARK);
  doc.text(badgeText, badgeX + (badgeW - badgeTextW) / 2, y + 26.5);

  const leftColMaxW = Math.max(60, badgeX - textStartX - 6);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14.5);
  doc.setTextColor(255, 255, 255);
  doc.text("Candidate Evaluation Report", textStartX, y + 12);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(...TROVEN_BLUE_LIGHT);
  const titleLines = doc.splitTextToSize(data.interviewTitle || "Technical Assessment", leftColMaxW);
  doc.text(titleLines[0], textStartX, y + 18.5);

  // Candidate Name on its own line, Email cleanly below it (prevents any overlap)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(255, 255, 255);
  const candName = data.candidateName || "Candidate";
  const nameLines = doc.splitTextToSize(candName, leftColMaxW);
  doc.text(nameLines[0], textStartX, y + 25.5);

  let metaBottomY = y + 31;
  if (data.candidateEmail) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...TROVEN_BLUE_LIGHT);
    const emailLines = doc.splitTextToSize(data.candidateEmail, leftColMaxW);
    doc.text(emailLines[0], textStartX, metaBottomY);
    metaBottomY += 5.5;
  }

  // Verification status line on banner
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...TROVEN_BLUE_LIGHT);
  doc.text(
    candidatePhoto ? "Camera Verification: Captured at Interview Start" : "Camera Verification: Not Captured",
    textStartX,
    Math.min(y + bannerHeight - 4, metaBottomY),
  );

  y += bannerHeight + 8;

  // ── 2. SCORE & RECOMMENDATION SUMMARY CARD ──────────────────────────
  const scoreVal = data.overallScore !== null && data.overallScore !== undefined ? Number(data.overallScore) : null;
  const scorePct = scoreVal !== null ? Math.round(scoreVal <= 10 ? scoreVal * 10 : scoreVal) : null;

  let recText = "UNDER REVIEW";
  let recBg: [number, number, number] = TROVEN_BLUE_LIGHT;
  let recFg: [number, number, number] = TROVEN_BLUE_DARK;
  if (scorePct !== null) {
    if (scorePct >= 75) {
      recText = "STRONG HIRE";
      recBg = TROVEN_PASS_BG;
      recFg = TROVEN_PASS_FG;
    } else if (scorePct >= 60) {
      recText = "RECOMMENDED";
      recBg = TROVEN_BLUE_LIGHT;
      recFg = TROVEN_BLUE_DARK;
    } else {
      recText = "BELOW BENCHMARK";
      recBg = TROVEN_FAIL_BG;
      recFg = TROVEN_FAIL_FG;
    }
  }

  const summaryCardH = 28;
  doc.setFillColor(...TROVEN_SURFACE);
  doc.setDrawColor(...TROVEN_BORDER);
  doc.setLineWidth(0.35);
  doc.roundedRect(margin, y, contentWidth, summaryCardH, 3, 3, "FD");

  // Subtle Troven blue left bar inside summary card
  doc.setFillColor(...TROVEN_BLUE_ACCENT);
  doc.roundedRect(margin, y, 2.5, summaryCardH, 1.5, 1.5, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...TROVEN_TEXT_MUTED);
  doc.text("OVERALL MATCH SCORE", margin + 8, y + 8.5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(19);
  doc.setTextColor(...TROVEN_TEXT_PRIMARY);
  const scoreDisplay = scorePct !== null ? `${scorePct}%` : "Pending";
  const scoreDisplayW = doc.getTextWidth(scoreDisplay);
  doc.text(scoreDisplay, margin + 8, y + 19.5);

  if (scoreVal !== null) {
    const scaleVal = scoreVal <= 10 ? scoreVal : scoreVal / 10;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(...TROVEN_TEXT_MUTED);
    doc.text(`(${scaleVal.toFixed(1)} / 10)`, margin + 8 + scoreDisplayW + 3, y + 19);
  }

  const recBoxW = 54;
  const recBoxX = pageWidth - margin - 7 - recBoxW;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...TROVEN_TEXT_MUTED);
  doc.text("RECOMMENDATION", recBoxX, y + 8.5);

  doc.setFillColor(...recBg);
  doc.roundedRect(recBoxX, y + 11.5, recBoxW, 9.5, 2, 2, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...recFg);
  const recTextW = doc.getTextWidth(recText);
  doc.text(recText, recBoxX + (recBoxW - recTextW) / 2, y + 17.6);

  y += summaryCardH + 9;

  // ── 3. EXECUTIVE SUMMARY ────────────────────────────────────────────
  if (data.summary) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    const summaryLines = doc.splitTextToSize(data.summary, contentWidth - 10);
    const summaryBoxH = 14 + summaryLines.length * 4.6;
    checkPageBreak(summaryBoxH + 6);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(...TROVEN_BLUE);
    doc.text("Executive Summary", margin, y);
    y += 5;

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...TROVEN_BORDER);
    doc.setLineWidth(0.35);
    const cardBodyH = summaryLines.length * 4.6 + 8;
    doc.roundedRect(margin, y, contentWidth, cardBodyH, 2.5, 2.5, "FD");

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...TROVEN_TEXT_SECONDARY);
    doc.text(summaryLines, margin + 5, y + 6);
    y += cardBodyH + 8;
  }

  // ── 4. VERIFIED STRENGTHS & AREAS FOR IMPROVEMENT ──────────────────
  const { verifiedStrengths, areasToImprove } = partitionInsights(
    data.strengths,
    data.improvements,
    data.keyInsights,
  );
  if (verifiedStrengths.length > 0 || areasToImprove.length > 0) {
    const colGap = 6;
    const colW = (contentWidth - colGap) / 2;
    const innerColW = colW - 8;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    const sBullets = verifiedStrengths.slice(0, 4).map((st) => doc.splitTextToSize(`• ${st}`, innerColW));
    const iBullets = areasToImprove.slice(0, 4).map((imp) => doc.splitTextToSize(`• ${imp}`, innerColW));
    const sHeight = sBullets.length > 0 ? sBullets.reduce((acc, lines) => acc + lines.length * 4.2 + 2, 12) : 0;
    const iHeight = iBullets.length > 0 ? iBullets.reduce((acc, lines) => acc + lines.length * 4.2 + 2, 12) : 0;
    const boxH = Math.max(sHeight, iHeight);
    checkPageBreak(boxH + 8);

    if (sBullets.length > 0) {
      doc.setFillColor(...TROVEN_PASS_BG);
      doc.setDrawColor(167, 243, 208);
      doc.setLineWidth(0.3);
      doc.roundedRect(margin, y, colW, boxH, 2.5, 2.5, "FD");

      let sy = y + 6.5;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.setTextColor(...TROVEN_PASS_FG);
      doc.text("Key Verified Strengths", margin + 4, sy);
      sy += 6;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(...TROVEN_TEXT_SECONDARY);
      for (const bulletLines of sBullets) {
        doc.text(bulletLines, margin + 4, sy);
        sy += bulletLines.length * 4.2 + 2;
      }
    }

    if (iBullets.length > 0) {
      const rightColX = margin + colW + colGap;
      doc.setFillColor(...TROVEN_FAIL_BG);
      doc.setDrawColor(254, 205, 211);
      doc.setLineWidth(0.3);
      doc.roundedRect(rightColX, y, colW, boxH, 2.5, 2.5, "FD");

      let iy = y + 6.5;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.setTextColor(...TROVEN_FAIL_FG);
      doc.text("Areas for Improvement", rightColX + 4, iy);
      iy += 6;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(...TROVEN_TEXT_SECONDARY);
      for (const bulletLines of iBullets) {
        doc.text(bulletLines, rightColX + 4, iy);
        iy += bulletLines.length * 4.2 + 2;
      }
    }

    y += boxH + 9;
  }

  // ── 5. EVALUATION CRITERIA BREAKDOWN ────────────────────────────────
  const criteria = data.criteriaEvaluations || [];
  if (criteria.length > 0) {
    checkPageBreak(26);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(...TROVEN_BLUE);
    doc.text("Competency Criteria Breakdown", margin, y);
    doc.setDrawColor(...TROVEN_BORDER);
    doc.setLineWidth(0.4);
    doc.line(margin, y + 2.5, pageWidth - margin, y + 2.5);
    y += 8;

    for (const cr of criteria) {
      const cName = cr.name || cr.category || "Criterion";
      const cReason = cr.evaluation || cr.reasoning || "";
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.2);
      const cReasonLines = cReason ? doc.splitTextToSize(cReason, contentWidth - 10) : [];
      const rowH = (cReasonLines.length > 0 ? 11 + cReasonLines.length * 4.2 : 10) + 2;
      checkPageBreak(rowH + 4);

      doc.setFillColor(...TROVEN_SURFACE);
      doc.setDrawColor(...TROVEN_BORDER);
      doc.setLineWidth(0.35);
      doc.roundedRect(margin, y, contentWidth, rowH, 2.5, 2.5, "FD");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(...TROVEN_TEXT_PRIMARY);
      const nameLines = doc.splitTextToSize(cName, contentWidth - 30);
      doc.text(nameLines[0], margin + 5, y + 6);

      if (cr.score !== undefined && cr.score !== null) {
        const cScore = Number(cr.score);
        const cScoreStr = `${cScore}/10`;
        doc.setFillColor(...TROVEN_BLUE_LIGHT);
        doc.roundedRect(pageWidth - margin - 23, y + 2.2, 18, 5.5, 1.5, 1.5, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        doc.setTextColor(...TROVEN_BLUE);
        const cScoreW = doc.getTextWidth(cScoreStr);
        doc.text(cScoreStr, pageWidth - margin - 23 + (18 - cScoreW) / 2, y + 5.9);
      }

      if (cReasonLines.length > 0) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.2);
        doc.setTextColor(...TROVEN_TEXT_SECONDARY);
        doc.text(cReasonLines, margin + 5, y + 11.5);
      }

      y += rowH + 4;
    }
    y += 4;
  }

  // ── 6. DETAILED QUESTION-BY-QUESTION EVALUATIONS ─────────────────────
  const qEvals = data.questionEvaluations || [];
  if (qEvals.length > 0) {
    checkPageBreak(28);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(...TROVEN_BLUE);
    doc.text("Detailed Question Evaluations", margin, y);
    doc.setDrawColor(...TROVEN_BORDER);
    doc.setLineWidth(0.4);
    doc.line(margin, y + 2.5, pageWidth - margin, y + 2.5);
    y += 8;

    qEvals.forEach((qe, idx) => {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      const qTitleLines = doc.splitTextToSize(`Q${idx + 1}: ${qe.question || "Question"}`, contentWidth - 30);
      const qHeaderH = Math.max(9, qTitleLines.length * 4.4 + 4.5);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      const evalLines = qe.evaluation ? doc.splitTextToSize(qe.evaluation, contentWidth - 10) : [];

      doc.setFont("helvetica", "italic");
      doc.setFontSize(8);
      const evLines = qe.evidence ? doc.splitTextToSize(`Evidence: "${qe.evidence}"`, contentWidth - 12) : [];

      const evalHeight = evalLines.length > 0 ? evalLines.length * 4.2 + 3 : 0;
      const evHeight = evLines.length > 0 ? evLines.length * 4 + 3 : 0;
      const bodyPadding = evalHeight > 0 || evHeight > 0 ? 5 : 0;
      const totalCardH = qHeaderH + evalHeight + evHeight + bodyPadding;

      checkPageBreak(totalCardH + 5);

      // Outer white card around question + evaluation + evidence
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...TROVEN_BORDER);
      doc.setLineWidth(0.35);
      doc.roundedRect(margin, y, contentWidth, totalCardH, 2.5, 2.5, "FD");

      // Question header strip
      doc.setFillColor(...TROVEN_BLUE_LIGHT);
      doc.roundedRect(margin, y, contentWidth, qHeaderH, 2.5, 2.5, "F");
      if (evalHeight > 0 || evHeight > 0) {
        doc.rect(margin, y + qHeaderH - 2, contentWidth, 2, "F");
      }

      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(...TROVEN_TEXT_PRIMARY);
      doc.text(qTitleLines, margin + 4.5, y + 5.5);

      // Score badge centered cleanly in Troven Blue
      const qScore = qe.score !== undefined && qe.score !== null ? Number(qe.score) : null;
      if (qScore !== null) {
        const qScoreStr = `${qScore}/10`;
        doc.setFillColor(...TROVEN_BLUE_ACCENT);
        doc.roundedRect(pageWidth - margin - 22.5, y + 1.8, 18, 5.5, 1.5, 1.5, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        doc.setTextColor(255, 255, 255);
        const qScoreW = doc.getTextWidth(qScoreStr);
        doc.text(qScoreStr, pageWidth - margin - 22.5 + (18 - qScoreW) / 2, y + 5.5);
      }

      let bodyY = y + qHeaderH + 5;
      if (evalLines.length > 0) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.setTextColor(...TROVEN_TEXT_SECONDARY);
        doc.text(evalLines, margin + 4.5, bodyY);
        bodyY += evalLines.length * 4.2 + 2.5;
      }

      if (evLines.length > 0) {
        doc.setFont("helvetica", "italic");
        doc.setFontSize(8);
        doc.setTextColor(...TROVEN_TEXT_MUTED);
        doc.text(evLines, margin + 5.5, bodyY);
      }

      y += totalCardH + 5;
    });
    y += 3;
  }

  // ── 7. INTERVIEW TRANSCRIPT (Left: AI Interviewer, Right: Candidate) ──
  const messages = data.messages || [];
  if (messages.length > 0) {
    checkPageBreak(28);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(...TROVEN_BLUE);
    doc.text("Interview Transcript", margin, y);
    doc.setDrawColor(...TROVEN_BORDER);
    doc.setLineWidth(0.4);
    doc.line(margin, y + 2.5, pageWidth - margin, y + 2.5);
    y += 9;

    const maxBubbleW = contentWidth * 0.72;
    const minBubbleW = 54;
    const padX = 4.5;
    const padTop = 5.5;
    const lineH = 4.2;

    messages.forEach((msg) => {
      const roleLower = (msg.role || "").toLowerCase();
      const isCandidate = roleLower === "user" || roleLower === "candidate";
      const speaker = isCandidate ? data.candidateName || "Candidate" : "AI Interviewer";
      const text = (msg.content || "").trim();
      if (!text) return;

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      const maxTextW = maxBubbleW - padX * 2;
      const textLines = doc.splitTextToSize(text, maxTextW);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      const speakerW = doc.getTextWidth(speaker);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      const longestLineW = textLines.reduce((maxW: number, ln: string) => {
        const w = doc.getTextWidth(ln);
        return w > maxW ? w : maxW;
      }, speakerW);

      const bubbleW = Math.min(maxBubbleW, Math.max(minBubbleW, longestLineW + padX * 2 + 1));
      const bubbleH = padTop + 4 + textLines.length * lineH + 3.5;

      checkPageBreak(bubbleH + 4);

      const bubbleX = isCandidate ? pageWidth - margin - bubbleW : margin;

      if (isCandidate) {
        // Right-aligned Candidate bubble: crisp white surface with subtle slate/blue border
        doc.setFillColor(...TROVEN_SURFACE);
        doc.setDrawColor(...TROVEN_BORDER);
      } else {
        // Left-aligned AI Interviewer bubble: soft Troven Ice tint
        doc.setFillColor(...TROVEN_BLUE_LIGHT);
        doc.setDrawColor(199, 217, 250);
      }
      doc.setLineWidth(0.35);
      doc.roundedRect(bubbleX, y, bubbleW, bubbleH, 2.5, 2.5, "FD");

      // Speaker label
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.setTextColor(...(isCandidate ? TROVEN_TEXT_PRIMARY : TROVEN_BLUE));
      doc.text(speaker, bubbleX + padX, y + padTop);

      // Message text
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(...TROVEN_TEXT_SECONDARY);
      doc.text(textLines, bubbleX + padX, y + padTop + 4.8);

      y += bubbleH + 4.5;
    });
  }

  // ── 8. FOOTER ON ALL PAGES ──────────────────────────────────────────
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...TROVEN_TEXT_MUTED);
    doc.text("Confidential • Troven AI Interview Platform • https://interview.troven.in", margin, pageHeight - 8);
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - margin - 20, pageHeight - 8);
  }

  const arrayBuffer = doc.output("arraybuffer");
  return Buffer.from(arrayBuffer);
}

/**
 * Generates the candidate scorecard PDF and uploads directly to AWS S3.
 * Returns the public S3 URL of the generated report.
 */
export async function generateAndUploadReportPdf(data: ReportData): Promise<string | null> {
  try {
    const pdfBuffer = await generateReportPdfBuffer(data);
    log.info(`Generated report PDF for session ${data.sessionId} (${pdfBuffer.length} bytes)`);

    if (!isS3Configured) {
      log.warn("S3 is not configured; skipping S3 report upload");
      return null;
    }

    const key = `reports/${data.sessionId}_report.pdf`;
    const s3Result = await uploadToS3({
      key,
      body: pdfBuffer,
      contentType: "application/pdf",
    });

    log.info(`Report PDF successfully uploaded to S3: ${s3Result.url}`);
    return s3Result.url;
  } catch (err) {
    log.error(`Failed to generate or upload report PDF for session ${data.sessionId}:`, err);
    return null;
  }
}
