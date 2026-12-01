import { jsPDF } from "jspdf";
import { createLogger } from "@/lib/logger";
import { isS3Configured, uploadToS3 } from "@/lib/s3";

const log = createLogger("lib/report-pdf");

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
  completedAt?: string | Date | null;
  durationSeconds?: number | null;
  overallScore?: number | null;
  summary?: string | null;
  themes?: string[] | null;
  strengths?: string[] | null;
  improvements?: string[] | null;
  questionEvaluations?: QuestionEvalItem[] | null;
  criteriaEvaluations?: CriteriaEvalItem[] | null;
  messages?: MessageItem[] | null;
}

export function generateReportPdfBuffer(data: ReportData): Buffer {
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

  const checkPageBreak = (neededHeight: number) => {
    if (y + neededHeight > pageHeight - 18) {
      doc.addPage();
      y = margin;
      drawPageHeader();
    }
  };

  const drawPageHeader = () => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(140, 140, 140);
    doc.text("TROVEN AI INTERVIEW SCORECARD", margin, 10);
    doc.text(
      data.interviewTitle || "AI Interview",
      pageWidth - margin - doc.getTextWidth(data.interviewTitle || "AI Interview"),
      10,
    );
    doc.setDrawColor(230, 230, 230);
    doc.setLineWidth(0.3);
    doc.line(margin, 12, pageWidth - margin, 12);
  };

  // ── 1. HEADER BANNER ─────────────────────────────────────────────
  doc.setFillColor(15, 23, 42); // slate-900
  doc.roundedRect(margin, y, contentWidth, 32, 3, 3, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(255, 255, 255);
  doc.text("Candidate Evaluation Report", margin + 6, y + 10);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(203, 213, 225); // slate-300
  doc.text(data.interviewTitle || "Technical Assessment", margin + 6, y + 17);

  // Candidate Name & Email
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(255, 255, 255);
  doc.text(data.candidateName || "Candidate", margin + 6, y + 26);

  if (data.candidateEmail) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(148, 163, 184); // slate-400
    doc.text(` (${data.candidateEmail})`, margin + 6 + doc.getTextWidth(data.candidateName || "Candidate") + 2, y + 26);
  }

  // Right side of banner: Date & Duration
  const dateStr = data.completedAt
    ? new Date(data.completedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
    : new Date().toLocaleDateString("en-US");
  const durationMin = data.durationSeconds ? Math.round(data.durationSeconds / 60) : null;
  const durationStr = durationMin ? `${durationMin} mins` : "Completed";

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  const rightMeta = `Date: ${dateStr}   |   Duration: ${durationStr}`;
  doc.text(rightMeta, pageWidth - margin - 6 - doc.getTextWidth(rightMeta), y + 12);

  // Status Badge on banner
  const badgeText = "VERIFIED SESSION";
  doc.setFillColor(30, 58, 138); // blue-900
  const badgeW = doc.getTextWidth(badgeText) + 8;
  doc.roundedRect(pageWidth - margin - 6 - badgeW, y + 19, badgeW, 7, 2, 2, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(147, 197, 253); // blue-300
  doc.text(badgeText, pageWidth - margin - 6 - badgeW + 4, y + 24);

  y += 38;

  // ── 2. SCORE & RECOMMENDATION SUMMARY CARD ────────────────────────
  const scoreVal = data.overallScore !== null && data.overallScore !== undefined ? Number(data.overallScore) : null;
  const scorePct = scoreVal !== null ? Math.round(scoreVal <= 10 ? scoreVal * 10 : scoreVal) : null;

  let recText = "UNDER REVIEW";
  let recBg = [241, 245, 249]; // slate-100
  let recFg = [71, 85, 105]; // slate-600
  if (scorePct !== null) {
    if (scorePct >= 75) {
      recText = "STRONG HIRE";
      recBg = [220, 252, 231]; // green-100
      recFg = [22, 101, 52]; // green-800
    } else if (scorePct >= 60) {
      recText = "HIRE / RECOMMENDED";
      recBg = [219, 234, 254]; // blue-100
      recFg = [30, 64, 175]; // blue-800
    } else {
      recText = "BELOW BENCHMARK";
      recBg = [254, 226, 226]; // red-100
      recFg = [153, 27, 27]; // red-800
    }
  }

  doc.setFillColor(248, 250, 252); // slate-50
  doc.setDrawColor(226, 232, 240); // slate-200
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, y, contentWidth, 24, 3, 3, "FD");

  // Left Score Display
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text("OVERALL MATCH SCORE", margin + 6, y + 7);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(15, 23, 42);
  const scoreDisplay = scorePct !== null ? `${scorePct}%` : "Pending";
  doc.text(scoreDisplay, margin + 6, y + 17);

  if (scoreVal !== null) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(` (${scoreVal.toFixed(1)} / 10)`, margin + 6 + doc.getTextWidth(scoreDisplay) + 2, y + 16);
  }

  // Right Recommendation Display
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  const recLabel = "RECOMMENDATION";
  doc.text(recLabel, pageWidth - margin - 60, y + 7);

  doc.setFillColor(recBg[0], recBg[1], recBg[2]);
  doc.roundedRect(pageWidth - margin - 62, y + 10, 56, 9, 2, 2, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(recFg[0], recFg[1], recFg[2]);
  doc.text(recText, pageWidth - margin - 60 + 2, y + 16);

  y += 30;

  // ── 3. EXECUTIVE SUMMARY ──────────────────────────────────────────
  if (data.summary) {
    checkPageBreak(30);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text("Executive Summary", margin, y);
    y += 5;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    const summaryLines = doc.splitTextToSize(data.summary, contentWidth);
    doc.text(summaryLines, margin, y);
    y += summaryLines.length * 4.5 + 4;
  }

  // ── 4. VERIFIED STRENGTHS & IMPROVEMENTS ────────────────────────────
  const strengths = data.strengths || [];
  const improvements = data.improvements || [];
  if (strengths.length > 0 || improvements.length > 0) {
    checkPageBreak(35);

    const colW = (contentWidth - 6) / 2;

    // Strengths Column
    if (strengths.length > 0) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(22, 101, 52); // green-800
      doc.text("Key Verified Strengths", margin, y);

      let sy = y + 5;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(51, 65, 85);
      for (const st of strengths.slice(0, 4)) {
        const bulletLines = doc.splitTextToSize(`• ${st}`, colW);
        doc.text(bulletLines, margin, sy);
        sy += bulletLines.length * 4 + 1;
      }
    }

    // Improvements Column
    if (improvements.length > 0) {
      const rightColX = margin + colW + 6;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(180, 83, 9); // amber-700
      doc.text("Areas for Improvement", rightColX, y);

      let iy = y + 5;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(51, 65, 85);
      for (const imp of improvements.slice(0, 4)) {
        const bulletLines = doc.splitTextToSize(`• ${imp}`, colW);
        doc.text(bulletLines, rightColX, iy);
        iy += bulletLines.length * 4 + 1;
      }
    }

    y += 28;
  }

  // ── 5. DETAILED QUESTION-BY-QUESTION EVALUATIONS ─────────────────────
  const qEvals = data.questionEvaluations || [];
  if (qEvals.length > 0) {
    checkPageBreak(25);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text("Detailed Question Evaluations", margin, y);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + 2, pageWidth - margin, y + 2);
    y += 8;

    qEvals.forEach((qe, idx) => {
      checkPageBreak(32);

      // Question Box
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(margin, y, contentWidth, 7, 1.5, 1.5, "FD");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(30, 41, 59);
      doc.text(`Q${idx + 1}: ${(qe.question || "Question").slice(0, 85)}`, margin + 3, y + 5);

      // Score badge
      const qScore = qe.score !== undefined && qe.score !== null ? Number(qe.score) : null;
      if (qScore !== null) {
        doc.setFillColor(238, 242, 255); // indigo-50
        doc.roundedRect(pageWidth - margin - 22, y + 1, 20, 5, 1, 1, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        doc.setTextColor(79, 70, 229); // indigo-600
        doc.text(`${qScore}/10`, pageWidth - margin - 18, y + 4.5);
      }
      y += 10;

      // Evaluation text
      if (qe.evaluation) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.setTextColor(71, 85, 105);
        const evalLines = doc.splitTextToSize(qe.evaluation, contentWidth - 4);
        checkPageBreak(evalLines.length * 4);
        doc.text(evalLines, margin + 2, y);
        y += evalLines.length * 4 + 2;
      }

      // Evidence Quote
      if (qe.evidence) {
        checkPageBreak(12);
        doc.setFont("helvetica", "italic");
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        const evLines = doc.splitTextToSize(`Evidence: "${qe.evidence}"`, contentWidth - 6);
        doc.text(evLines, margin + 4, y);
        y += evLines.length * 3.8 + 2;
      }

      y += 3;
    });
  }

  // ── 6. INTERVIEW TRANSCRIPT (CONDENSED) ────────────────────────────
  const messages = data.messages || [];
  if (messages.length > 0) {
    checkPageBreak(25);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text("Interview Transcript", margin, y);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + 2, pageWidth - margin, y + 2);
    y += 8;

    messages.forEach((msg) => {
      const roleLower = (msg.role || "").toLowerCase();
      const isCandidate = roleLower === "user" || roleLower === "candidate";
      const speaker = isCandidate ? (data.candidateName || "Candidate") : "AI Interviewer";
      const text = msg.content || "";
      if (!text.trim()) return;

      const speakerPrefix = `${speaker}: `;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(isCandidate ? 30 : 79, isCandidate ? 64 : 70, isCandidate ? 175 : 229);

      const textLines = doc.splitTextToSize(`${speakerPrefix}${text}`, contentWidth - 4);
      checkPageBreak(textLines.length * 3.8 + 2);

      doc.text(textLines, margin + 2, y);
      y += textLines.length * 3.8 + 2.5;
    });
  }

  // ── 7. FOOTER ON ALL PAGES ────────────────────────────────────────
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(160, 160, 160);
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
    const pdfBuffer = generateReportPdfBuffer(data);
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
