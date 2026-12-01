const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN_X = 44;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
const BOTTOM_LIMIT = 68;

function sanitizePdfText(value) {
  const normalized = String(value ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2022\u00B7]/g, '|')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return normalized
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapText(text, maxChars = 84) {
  const cleaned = String(text ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2022\u00B7]/g, '|')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E\n]/g, ' ');
  const paragraphs = cleaned.split(/\r?\n/);
  const lines = [];
  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      continue;
    }
    let current = '';
    for (const word of words) {
      if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= maxChars) {
        current = `${current} ${word}`;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines.length > 0 ? lines : ['-'];
}

export function buildPatientSummaryPdfBytes(summary) {
  const pages = [];
  let commands = [];
  let y = PAGE_HEIGHT - 44;

  const pushPage = () => {
    if (commands.length > 0) {
      pages.push(commands);
    }
    commands = [];
    y = PAGE_HEIGHT - 54;
  };

  const ensureSpace = (neededHeight) => {
    if (y - neededHeight < BOTTOM_LIMIT) {
      pushPage();
    }
  };

  const drawText = (text, x, posY, font = 'F1', size = 10, rgb = [0.16, 0.22, 0.17]) => {
    commands.push(
      `BT /${font} ${size} Tf ${rgb[0]} ${rgb[1]} ${rgb[2]} rg 1 0 0 1 ${x} ${posY} Tm (${sanitizePdfText(text)}) Tj ET`
    );
  };

  const drawRect = (x, posY, w, h, fillRgb, strokeRgb = null) => {
    commands.push(`${fillRgb[0]} ${fillRgb[1]} ${fillRgb[2]} rg`);
    if (strokeRgb) {
      commands.push(`${strokeRgb[0]} ${strokeRgb[1]} ${strokeRgb[2]} RG 0.7 w`);
      commands.push(`${x} ${posY} ${w} ${h} re B`);
    } else {
      commands.push(`${x} ${posY} ${w} ${h} re f`);
    }
  };

  const drawLine = (x1, y1, x2, y2, rgb = [0.82, 0.85, 0.80]) => {
    commands.push(`${rgb[0]} ${rgb[1]} ${rgb[2]} RG 0.8 w ${x1} ${y1} m ${x2} ${y2} l S`);
  };

  const drawSectionHeader = (title) => {
    ensureSpace(44);
    y -= 8;
    drawRect(MARGIN_X, y - 18, CONTENT_WIDTH, 22, [0.92, 0.95, 0.91], [0.80, 0.86, 0.79]);
    drawText(title.toUpperCase(), MARGIN_X + 10, y - 11, 'F2', 10, [0.22, 0.36, 0.24]);
    y -= 30;
  };

  const drawKeyValue = (label, value) => {
    const wrapped = wrapText(value || 'Not provided', 64);
    ensureSpace(wrapped.length * 14 + 6);
    drawText(`${label}:`, MARGIN_X + 6, y, 'F2', 9.5, [0.27, 0.35, 0.28]);
    wrapped.forEach((line, index) => {
      drawText(line, MARGIN_X + 150, y - index * 14, 'F1', 9.5, [0.14, 0.19, 0.15]);
    });
    y -= wrapped.length * 14 + 4;
  };

  const drawParagraph = (text, bullet = false) => {
    const wrapped = wrapText(text, bullet ? 78 : 84);
    ensureSpace(wrapped.length * 14 + 4);
    wrapped.forEach((line, index) => {
      const prefix = bullet && index === 0 ? '- ' : bullet ? '  ' : '';
      drawText(`${prefix}${line}`, MARGIN_X + 8, y - index * 14, 'F1', 9.5, [0.18, 0.24, 0.19]);
    });
    y -= wrapped.length * 14 + 4;
  };

  drawRect(MARGIN_X, PAGE_HEIGHT - 112, CONTENT_WIDTH, 72, [0.294, 0.42, 0.314]);
  drawText('AURA HEALTHCARE', MARGIN_X + 18, PAGE_HEIGHT - 64, 'F2', 10, [0.86, 0.93, 0.86]);
  drawText('PATIENT CLINICAL SUMMARY', MARGIN_X + 18, PAGE_HEIGHT - 84, 'F2', 17, [1, 1, 1]);
  drawText(
    `Clinician: ${summary.clinicianName || 'Doctor'}   |   Generated: ${summary.generatedAt || ''}`,
    MARGIN_X + 18,
    PAGE_HEIGHT - 101,
    'F1',
    8.5,
    [0.91, 0.95, 0.91]
  );
  y = PAGE_HEIGHT - 128;

  drawSectionHeader('Patient Profile');
  drawKeyValue('Patient Name', summary.patientName);
  drawKeyValue('Username', `@${summary.patientUsername || 'patient'}`);
  drawKeyValue('Email', summary.email || 'Not shared');
  drawKeyValue('Gender & Age', summary.genderAge || 'Not shared');
  if (summary.cycleInfo) {
    drawKeyValue('Cycle Summary', summary.cycleInfo);
  }
  drawKeyValue('Consultations', String(summary.consultationCount ?? 0));
  drawKeyValue('Latest Consultation', `${summary.latestStatus || 'Active'} - ${summary.latestReason || 'Consultation'}`);

  drawSectionHeader(`Daily Wellness Telemetry (${summary.selectedDateLabel || 'Today'})`);
  if (summary.shareWellnessData && summary.dayMetrics) {
    drawKeyValue('Steps', `${Number(summary.dayMetrics.steps || 0).toLocaleString()} steps`);
    drawKeyValue('Calories', `${Number(summary.dayMetrics.calories || 0).toLocaleString()} kcal`);
    drawKeyValue('Hydration', `${summary.dayMetrics.hydrationCups ?? 0} / 8 cups`);
    drawKeyValue('Sleep', `${summary.dayMetrics.sleepHours ?? 0} hrs`);
    drawKeyValue(
      'Treadmill Distance',
      `${(Number(summary.dayMetrics.treadmillDistanceMeters || 0) / 1000).toFixed(2)} km`
    );
    drawKeyValue('Mood', summary.dayMetrics.mood || 'Not logged');
  } else {
    drawParagraph('Extended daily wellness logs were not shared for this consultation.');
  }

  if (Array.isArray(summary.recentDailyHistory) && summary.recentDailyHistory.length > 0) {
    drawSectionHeader('Recent Daily History');
    for (const day of summary.recentDailyHistory.slice(0, 7)) {
      drawParagraph(
        `${day.date}: ${Number(day.steps || 0).toLocaleString()} steps | ${Number(day.calories || 0).toLocaleString()} kcal | ${day.hydrationCups ?? 0} cups water | ${day.sleepHours ?? 0}h sleep`,
        true
      );
    }
  }

  drawSectionHeader("Women's Health Care Plan");
  if (summary.carePlan?.hasActivePlan) {
    if (summary.carePlan.assessment) drawKeyValue('Assessment', summary.carePlan.assessment);
    if (summary.carePlan.carePlan) drawKeyValue('Care Plan', summary.carePlan.carePlan);
    if (summary.carePlan.followUpDate) drawKeyValue('Follow-up Date', summary.carePlan.followUpDate);
    if (summary.carePlan.screeningNotes) drawKeyValue('Screening Notes', summary.carePlan.screeningNotes);
    if (Array.isArray(summary.carePlan.checklist) && summary.carePlan.checklist.length > 0) {
      drawKeyValue('Checklist Items', `${summary.carePlan.checklist.length} item(s)`);
      for (const item of summary.carePlan.checklist) {
        drawParagraph(item.label || item, true);
      }
    }
  } else {
    drawParagraph("No Women's Health care plan has been saved yet.");
  }

  drawSectionHeader('Current Medications & E-Prescriptions');
  if (Array.isArray(summary.medications) && summary.medications.length > 0) {
    for (const med of summary.medications) {
      drawParagraph(`${med.name} (${med.subtitle || 'Prescribed'})`, true);
    }
  } else {
    drawParagraph('No medications or supplements have been prescribed yet.');
  }

  drawSectionHeader('Consultation Notes & Clinical History');
  if (Array.isArray(summary.consultations) && summary.consultations.length > 0) {
    for (const item of summary.consultations.slice(0, 6)) {
      ensureSpace(44);
      drawParagraph(
        `${item.dateLabel} | ${item.reason || 'General Consultation'} [${item.status || 'Scheduled'}]`,
        true
      );
      if (item.prescription) {
        drawParagraph(`Prescription: ${item.prescription}`);
      }
      if (item.clinicalNote) {
        drawParagraph(`Clinical Note: ${item.clinicalNote}`);
      }
      drawLine(MARGIN_X + 8, y + 2, PAGE_WIDTH - MARGIN_X - 8, y + 2, [0.9, 0.91, 0.88]);
      y -= 6;
    }
  } else {
    drawParagraph('No clinical notes recorded yet.');
  }

  pushPage();

  const totalPages = pages.length;
  const pageStreams = pages.map((pageCmds, idx) => {
    const footer = [
      `0.82 0.85 0.80 RG 0.7 w ${MARGIN_X} 44 m ${PAGE_WIDTH - MARGIN_X} 44 l S`,
      `BT /F1 8 Tf 0.42 0.48 0.43 rg 1 0 0 1 ${MARGIN_X} 30 Tm (AURA Healthcare - Confidential Patient Summary) Tj ET`,
      `BT /F1 8 Tf 0.42 0.48 0.43 rg 1 0 0 1 ${PAGE_WIDTH - MARGIN_X - 58} 30 Tm (Page ${idx + 1} of ${totalPages}) Tj ET`,
    ];
    return [...pageCmds, ...footer].join('\n');
  });

  const objects = [];
  const addObject = (body) => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = addObject('');
  const pagesId = addObject('');
  const fontRegularId = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const fontBoldId = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');

  const pageIds = [];
  const encoder = new TextEncoder();

  for (const stream of pageStreams) {
    const byteLen = encoder.encode(stream).length;
    const contentId = addObject(`<< /Length ${byteLen} >>\nstream\n${stream}\nendstream`);
    const pageId = addObject(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  const chunks = [];
  let offset = 0;
  const pushStr = (str) => {
    const bytes = encoder.encode(str);
    chunks.push(bytes);
    offset += bytes.length;
  };

  pushStr('%PDF-1.4\n');
  const xrefOffsets = [0];
  for (let i = 0; i < objects.length; i += 1) {
    xrefOffsets.push(offset);
    pushStr(`${i + 1} 0 obj\n${objects[i]}\nendobj\n`);
  }

  const xrefStart = offset;
  pushStr(`xref\n0 ${objects.length + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i < xrefOffsets.length; i += 1) {
    pushStr(`${String(xrefOffsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);

  const totalLength = chunks.reduce((sum, arr) => sum + arr.length, 0);
  const result = new Uint8Array(totalLength);
  let pos = 0;
  for (const arr of chunks) {
    result.set(arr, pos);
    pos += arr.length;
  }
  return result;
}

export function downloadPatientSummaryPdf(summary, filename) {
  const bytes = buildPatientSummaryPdfBytes(summary);
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.pdf') ? filename : `${filename}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
