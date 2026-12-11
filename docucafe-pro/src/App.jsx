import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Camera,
  Aperture,
  RefreshCw,
  VideoOff,
  ImagePlus,
  ScanLine,
  Download,
  FileText,
  RotateCw,
  Sparkles,
  Layers,
  ChevronUp,
  ChevronDown,
  Trash2,
  Scan,
  Files,
  FilePenLine,
  Upload,
  MousePointer2,
  Type,
  Eraser,
  Square,
  PenTool,
  Highlighter,
  Signature,
  Image as ImageIcon,
  Undo2,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  X,
  Merge,
  FilePlus2,
  Scissors,
  Folders,
  UserSquare2,
  Contact2,
  Printer,
  Gauge,
  UploadCloud,
  Zap,
  FileCog,
  Archive,
  Plus,
  FolderArchive,
  ShieldOff,
  Sun,
  Moon,
  CheckCircle2,
  AlertCircle,
  Info,
  PackagePlus,
  Check,
  Circle,
  Eye,
  FileSpreadsheet,
  Palette,
  Pipette,
  Move,
  GripVertical,
  Wand2,
  Grid,
  Crosshair,
} from 'lucide-react';
import { PDFDocument, rgb, StandardFonts, degrees } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import JSZip from 'jszip';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

// Standard A4 dimensions in PDF points (1 pt = 1/72 inch): 210mm x 297mm
const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;

// ============================================================================
// UTILITY HELPERS & PERCEPTUAL COLOR MATH
// ============================================================================

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function dataURLToUint8Array(dataURL) {
  const base64 = dataURL.split(',')[1];
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function hexToRgb(hex) {
  const clean = (hex || '#000000').replace('#', '').padEnd(6, '0');
  return {
    r: parseInt(clean.substring(0, 2), 16) || 0,
    g: parseInt(clean.substring(2, 4), 16) || 0,
    b: parseInt(clean.substring(4, 6), 16) || 0,
  };
}

function hexToRgbNorm(hex) {
  const { r, g, b } = hexToRgb(hex);
  return { r: r / 255, g: g / 255, b: b / 255 };
}

function rgbToHex(r, g, b) {
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('')
  );
}

function rgbToLab(r, g, b) {
  let rn = r / 255;
  let gn = g / 255;
  let bn = b / 255;

  rn = rn > 0.04045 ? Math.pow((rn + 0.055) / 1.055, 2.4) : rn / 12.92;
  gn = gn > 0.04045 ? Math.pow((gn + 0.055) / 1.055, 2.4) : gn / 12.92;
  bn = bn > 0.04045 ? Math.pow((bn + 0.055) / 1.055, 2.4) : bn / 12.92;

  let x = (rn * 0.4124 + gn * 0.3576 + bn * 0.1805) / 0.95047;
  let y = (rn * 0.2126 + gn * 0.7152 + bn * 0.0722) / 1.0;
  let z = (rn * 0.0193 + gn * 0.1192 + bn * 0.9505) / 1.08883;

  x = x > 0.008856 ? Math.cbrt(x) : 7.787 * x + 16 / 116;
  y = y > 0.008856 ? Math.cbrt(y) : 7.787 * y + 16 / 116;
  z = z > 0.008856 ? Math.cbrt(z) : 7.787 * z + 16 / 116;

  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

// ============================================================================
// EXPANDED MULTI-FONT CATALOG & AUTO-FONT DETECTION FOR SEJDA PDF EDITOR
// ============================================================================

const PDF_FONT_CATALOG = [
  { id: 'helvetica', label: 'Helvetica / Arial (Sans)', css: 'Helvetica, Arial, Inter, sans-serif', std: 'helvetica' },
  { id: 'inter', label: 'Inter / Calibri (Modern)', css: 'Inter, Calibri, system-ui, sans-serif', std: 'helvetica' },
  { id: 'verdana', label: 'Verdana / Tahoma (Wide)', css: 'Verdana, Tahoma, Geneva, sans-serif', std: 'helvetica' },
  { id: 'trebuchet', label: 'Trebuchet MS (Humanist)', css: '"Trebuchet MS", "Gill Sans", sans-serif', std: 'helvetica' },
  { id: 'times', label: 'Times New Roman (Serif)', css: '"Times New Roman", Times, serif', std: 'times' },
  { id: 'georgia', label: 'Georgia / Cambria (Editorial)', css: 'Georgia, Cambria, "Palatino Linotype", serif', std: 'times' },
  { id: 'garamond', label: 'Garamond / Bookman (Classic)', css: 'Garamond, "Book Antiqua", Palatino, serif', std: 'times' },
  { id: 'courier', label: 'Courier New (Typewriter)', css: '"Courier New", Courier, monospace', std: 'courier' },
  { id: 'consolas', label: 'Consolas / Menlo (Code/ID)', css: 'Consolas, Menlo, Monaco, monospace', std: 'courier' },
  { id: 'cursive', label: 'Brush Script / Handwritten', css: '"Brush Script MT", "Segoe Script", cursive', std: 'times' },
];

function mapPdfInternalFontToCatalog(pdfFontName = '') {
  const f = pdfFontName.toLowerCase();
  const isBold = f.includes('bold') || f.includes('black') || f.includes('heavy') || f.includes('demi') || f.includes('semibold');
  const isItalic = f.includes('italic') || f.includes('oblique');

  let fontFamily = 'helvetica';
  if (f.includes('courier') || f.includes('mono') || f.includes('consolas') || f.includes('menlo') || f.includes('typewriter')) {
    fontFamily = f.includes('consolas') || f.includes('menlo') ? 'consolas' : 'courier';
  } else if (f.includes('georgia') || f.includes('cambria') || f.includes('palatino')) {
    fontFamily = 'georgia';
  } else if (f.includes('garamond') || f.includes('bookman')) {
    fontFamily = 'garamond';
  } else if (f.includes('times') || f.includes('serif') || f.includes('roman') || f.includes('minion')) {
    fontFamily = 'times';
  } else if (f.includes('verdana') || f.includes('tahoma')) {
    fontFamily = 'verdana';
  } else if (f.includes('trebuchet') || f.includes('gill')) {
    fontFamily = 'trebuchet';
  } else if (f.includes('calibri') || f.includes('inter') || f.includes('segoe')) {
    fontFamily = 'inter';
  } else if (f.includes('script') || f.includes('cursive') || f.includes('hand')) {
    fontFamily = 'cursive';
  }

  return { fontFamily, isBold, isItalic };
}

function getStandardFontKey(fontFamily, bold, italic = false) {
  const entry = PDF_FONT_CATALOG.find((item) => item.id === fontFamily) || PDF_FONT_CATALOG[0];
  if (entry.std === 'times') {
    if (bold && italic) return StandardFonts.TimesRomanBoldItalic;
    if (bold) return StandardFonts.TimesRomanBold;
    if (italic) return StandardFonts.TimesRomanItalic;
    return StandardFonts.TimesRoman;
  }
  if (entry.std === 'courier') {
    if (bold && italic) return StandardFonts.CourierBoldOblique;
    if (bold) return StandardFonts.CourierBold;
    if (italic) return StandardFonts.CourierOblique;
    return StandardFonts.Courier;
  }
  if (bold && italic) return StandardFonts.HelveticaBoldOblique;
  if (bold) return StandardFonts.HelveticaBold;
  if (italic) return StandardFonts.HelveticaOblique;
  return StandardFonts.Helvetica;
}

function getCanvasFontString(fontFamily, bold, pxSize, italic = false) {
  const entry = PDF_FONT_CATALOG.find((item) => item.id === fontFamily) || PDF_FONT_CATALOG[0];
  const style = italic ? 'italic ' : '';
  const weight = bold ? 'bold ' : '';
  return `${style}${weight}${pxSize}px ${entry.css}`;
}

// ============================================================================
// SEJDA SMART FORM BOX / COMB GRID / INK COLOR DETECTOR
// ============================================================================

/**
 * Inspects rendered PDF pixels around (nx, ny) to automatically recognize:
 * 1. Small square checkboxes / radio boxes (for ticks, crosses, circles)
 * 2. Horizontal comb-grid cells (PAN number, Aadhaar, Mobile number, Pincode boxes)
 * 3. Blank underline fields & local background / ink colors
 */
function analyzePdfRegionAtPoint(canvas, nx, ny) {
  if (!canvas) return null;
  const W = canvas.width;
  const H = canvas.height;
  const px = Math.round(nx * W);
  const py = Math.round(ny * H);
  const ctx = canvas.getContext('2d');

  // Sample local background color around click (offset slightly to avoid line borders)
  const samplePatch = (cx, cy, r = 6) => {
    const x0 = Math.max(0, cx - r);
    const y0 = Math.max(0, cy - r);
    const w = Math.min(W - x0, r * 2 + 1);
    const h = Math.min(H - y0, r * 2 + 1);
    if (w <= 0 || h <= 0) return { bg: '#ffffff', ink: '#1e293b' };
    const { data } = ctx.getImageData(x0, y0, w, h);
    let bgR = 255, bgG = 255, bgB = 255, maxLum = -1;
    let inkR = 30, inkG = 41, inkB = 59, minLum = 999;
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      if (lum > maxLum) {
        maxLum = lum;
        bgR = data[i];
        bgG = data[i + 1];
        bgB = data[i + 2];
      }
      if (lum < minLum) {
        minLum = lum;
        inkR = data[i];
        inkG = data[i + 1];
        inkB = data[i + 2];
      }
    }
    return {
      bg: rgbToHex(bgR, bgG, bgB),
      ink: minLum < 160 ? rgbToHex(inkR, inkG, inkB) : '#1e293b',
    };
  };

  const localColors = samplePatch(px, py, 14);

  // Scan small search window for enclosed box borders (checkbox or comb cell)
  const searchR = Math.round(Math.min(W, H) * 0.055);
  const xStart = Math.max(0, px - searchR);
  const yStart = Math.max(0, py - searchR);
  const xEnd = Math.min(W - 1, px + searchR);
  const yEnd = Math.min(H - 1, py + searchR);
  const winW = xEnd - xStart + 1;
  const winH = yEnd - yStart + 1;
  if (winW < 10 || winH < 10) return { kind: 'point', ...localColors };

  const imgData = ctx.getImageData(xStart, yStart, winW, winH).data;
  const isDark = (lx, ly) => {
    const idx = (ly * winW + lx) * 4;
    const lum = 0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
    return lum < 175;
  };

  const cx = px - xStart;
  const cy = py - yStart;

  // Raycast from clicked point to find surrounding box walls
  let left = cx;
  while (left > 1 && !isDark(left, cy)) left--;
  let right = cx;
  while (right < winW - 2 && !isDark(right, cy)) right++;
  let top = cy;
  while (top > 1 && !isDark(cx, top)) top--;
  let bottom = cy;
  while (bottom < winH - 2 && !isDark(cx, bottom)) bottom++;

  const boxW = right - left;
  const boxH = bottom - top;
  const hitLeft = left > 1 && isDark(left, cy);
  const hitRight = right < winW - 2 && isDark(right, cy);
  const hitTop = top > 1 && isDark(cx, top);
  const hitBottom = bottom < winH - 2 && isDark(cx, bottom);

  // Case A: Enclosed Box detected (Checkbox or single Comb cell)
  if (hitLeft && hitRight && hitTop && hitBottom && boxW >= 8 && boxH >= 8 && boxW <= searchR * 1.8 && boxH <= searchR * 1.8) {
    // Check if there are adjacent comb cells horizontally (e.g., PAN 10 boxes, Mobile 10 boxes, Aadhaar 12 boxes, Pincode 6 boxes)
    const midY = yStart + Math.round((top + bottom) / 2);
    const cellW = boxW;
    let firstCellLeft = xStart + left;
    let cellCount = 1;

    // Walk left to find start of comb row
    let probeX = firstCellLeft - cellW;
    while (probeX > 10 && cellCount < 16) {
      const pData = ctx.getImageData(Math.max(0, probeX - 3), midY, 7, 1).data;
      let hasBorder = false;
      for (let i = 0; i < pData.length; i += 4) {
        if (0.299 * pData[i] + 0.587 * pData[i + 1] + 0.114 * pData[i + 2] < 175) {
          hasBorder = true;
          break;
        }
      }
      if (hasBorder) {
        firstCellLeft -= cellW;
        cellCount++;
        probeX -= cellW;
      } else {
        break;
      }
    }

    // Walk right to find end of comb row
    probeX = xStart + right + cellW;
    while (probeX < W - 10 && cellCount < 16) {
      const pData = ctx.getImageData(Math.max(0, probeX - 3), midY, 7, 1).data;
      let hasBorder = false;
      for (let i = 0; i < pData.length; i += 4) {
        if (0.299 * pData[i] + 0.587 * pData[i + 1] + 0.114 * pData[i + 2] < 175) {
          hasBorder = true;
          break;
        }
      }
      if (hasBorder) {
        cellCount++;
        probeX += cellW;
      } else {
        break;
      }
    }

    if (cellCount >= 4) {
      return {
        kind: 'comb',
        cellCount,
        x: firstCellLeft / W,
        y: (yStart + top) / H,
        cellW: cellW / W,
        cellH: boxH / H,
        ...localColors,
      };
    }

    return {
      kind: 'checkbox_box',
      x: (xStart + left) / W,
      y: (yStart + top) / H,
      w: boxW / W,
      h: boxH / H,
      ...localColors,
    };
  }

  // Case B: Horizontal underline detected below click
  if (hitBottom && boxH < searchR * 0.9) {
    return {
      kind: 'underline',
      x: nx,
      y: (yStart + bottom) / H,
      ...localColors,
    };
  }

  return { kind: 'point', ...localColors };
}

// ============================================================================
// MICROSOFT LENS-STYLE LIVE QUADRILATERAL EDGE DETECTOR & PERSPECTIVE DEWARP
// ============================================================================

/**
 * Finds the 4 corners [TL, TR, BR, BL] in normalized [0..1] coordinates of a document page
 * against a darker or contrasting desk/table background.
 */
function detectDocumentQuadFromCanvas(srcCanvas) {
  const W = srcCanvas.width;
  const H = srcCanvas.height;
  const ctx = srcCanvas.getContext('2d');
  const { data } = ctx.getImageData(0, 0, W, H);

  // Compute adaptive brightness threshold from border vs center
  let borderLumSum = 0;
  let borderSamples = 0;
  for (let x = 0; x < W; x += 4) {
    const idxTop = (2 * W + x) * 4;
    const idxBot = ((H - 3) * W + x) * 4;
    borderLumSum += 0.299 * data[idxTop] + 0.587 * data[idxTop + 1] + 0.114 * data[idxTop + 2];
    borderLumSum += 0.299 * data[idxBot] + 0.587 * data[idxBot + 1] + 0.114 * data[idxBot + 2];
    borderSamples += 2;
  }
  const avgBorderLum = borderSamples ? borderLumSum / borderSamples : 90;
  const thresh = Math.max(115, Math.min(205, avgBorderLum + 28));

  const mask = new Uint8Array(W * H);
  let count = 0;
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    if (lum > thresh) {
      mask[p] = 1;
      count++;
    }
  }

  // Fallback default quad with gentle inset if scene has low contrast
  const fallback = [
    { x: 0.12, y: 0.1 },
    { x: 0.88, y: 0.1 },
    { x: 0.88, y: 0.9 },
    { x: 0.12, y: 0.9 },
  ];

  if (count < W * H * 0.08 || count > W * H * 0.92) {
    return fallback;
  }

  // Extremal projection method to find the 4 corners of a rotated/tilted quadrilateral:
  // TL minimizes (x + y), BR maximizes (x + y), TR maximizes (x - y), BL minimizes (x - y)
  let minSum = Infinity, maxSum = -Infinity;
  let maxDiff = -Infinity, minDiff = Infinity;
  let tl = { x: W * 0.15, y: H * 0.15 };
  let br = { x: W * 0.85, y: H * 0.85 };
  let tr = { x: W * 0.85, y: H * 0.15 };
  let bl = { x: W * 0.15, y: H * 0.85 };

  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      const idx = y * W + x;
      if (!mask[idx]) continue;
      // Require 3x3 neighborhood density to ignore isolated specular glare dots
      const neighbors =
        mask[idx - 1] + mask[idx + 1] + mask[idx - W] + mask[idx + W];
      if (neighbors < 3) continue;

      const sum = x + y;
      const diff = x - y;
      if (sum < minSum) {
        minSum = sum;
        tl = { x, y };
      }
      if (sum > maxSum) {
        maxSum = sum;
        br = { x, y };
      }
      if (diff > maxDiff) {
        maxDiff = diff;
        tr = { x, y };
      }
      if (diff < minDiff) {
        minDiff = diff;
        bl = { x, y };
      }
    }
  }

  const area =
    0.5 *
    Math.abs(
      tl.x * tr.y - tr.x * tl.y +
      tr.x * br.y - br.x * tr.y +
      br.x * bl.y - bl.x * br.y +
      bl.x * tl.y - tl.x * bl.y
    );

  if (area < W * H * 0.1) return fallback;

  return [
    { x: +(tl.x / W).toFixed(4), y: +(tl.y / H).toFixed(4) },
    { x: +(tr.x / W).toFixed(4), y: +(tr.y / H).toFixed(4) },
    { x: +(br.x / W).toFixed(4), y: +(br.y / H).toFixed(4) },
    { x: +(bl.x / W).toFixed(4), y: +(bl.y / H).toFixed(4) },
  ];
}

/**
 * Solves an 8x8 linear system (Gaussian elimination) to compute the exact 3x3 Homography matrix
 * mapping destination rectangle corners -> tilted source quad corners [TL, TR, BR, BL].
 */
function computeHomographyMatrix(dstPts, srcPts) {
  const A = [];
  const B = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = dstPts[i];
    const { x: u, y: v } = srcPts[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    B.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    B.push(v);
  }

  const n = 8;
  for (let col = 0; col < n; col++) {
    let maxRow = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(A[row][col]) > Math.abs(A[maxRow][col])) maxRow = row;
    }
    [A[col], A[maxRow]] = [A[maxRow], A[col]];
    [B[col], B[maxRow]] = [B[maxRow], B[col]];

    const pivot = A[col][col] || 1e-10;
    for (let j = col; j < n; j++) A[col][j] /= pivot;
    B[col] /= pivot;

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = A[row][col];
      for (let j = col; j < n; j++) A[row][j] -= factor * A[col][j];
      B[row] -= factor * B[col];
    }
  }
  return [B[0], B[1], B[2], B[3], B[4], B[5], B[6], B[7], 1];
}

/**
 * Perspective-unwarps a tilted quadrilateral [TL, TR, BR, BL] into a perfectly straight rectangular page
 * with bilinear interpolation and color/clarity enhancement.
 */
async function perspectiveDewarpAndEnhance(srcDataUrl, quadNorm, options = {}, onProgress = null) {
  const {
    filter = 'color_vivid',
    brightness = 4,
    contrast = 10,
    rotation = 0,
  } = options;

  if (onProgress) onProgress(12);
  const img = await loadImage(srcDataUrl);
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = img.width;
  srcCanvas.height = img.height;
  const srcCtx = srcCanvas.getContext('2d');
  srcCtx.drawImage(img, 0, 0);
  const srcData = srcCtx.getImageData(0, 0, img.width, img.height).data;

  const q = quadNorm && quadNorm.length === 4
    ? quadNorm
    : [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
      ];

  const srcPts = q.map((pt) => ({ x: pt.x * img.width, y: pt.y * img.height }));
  const topW = Math.hypot(srcPts[1].x - srcPts[0].x, srcPts[1].y - srcPts[0].y);
  const botW = Math.hypot(srcPts[2].x - srcPts[3].x, srcPts[2].y - srcPts[3].y);
  const leftH = Math.hypot(srcPts[3].x - srcPts[0].x, srcPts[3].y - srcPts[0].y);
  const rightH = Math.hypot(srcPts[2].x - srcPts[1].x, srcPts[2].y - srcPts[1].y);

  const outW = Math.max(200, Math.round(Math.max(topW, botW)));
  const outH = Math.max(200, Math.round(Math.max(leftH, rightH)));

  const dstPts = [
    { x: 0, y: 0 },
    { x: outW, y: 0 },
    { x: outW, y: outH },
    { x: 0, y: outH },
  ];

  const H = computeHomographyMatrix(dstPts, srcPts);
  const warpedCanvas = document.createElement('canvas');
  warpedCanvas.width = outW;
  warpedCanvas.height = outH;
  const warpedCtx = warpedCanvas.getContext('2d');
  const outImgData = warpedCtx.createImageData(outW, outH);
  const dst = outImgData.data;

  const sW = img.width;
  const sH = img.height;

  for (let y = 0; y < outH; y++) {
    if (onProgress && y % 120 === 0) {
      onProgress(15 + Math.round((y / outH) * 55));
    }
    for (let x = 0; x < outW; x++) {
      const denom = H[6] * x + H[7] * y + H[8];
      const sx = (H[0] * x + H[1] * y + H[2]) / denom;
      const sy = (H[3] * x + H[4] * y + H[5]) / denom;

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const dIdx = (y * outW + x) * 4;

      if (x0 >= 0 && x0 < sW - 1 && y0 >= 0 && y0 < sH - 1) {
        const fx = sx - x0;
        const fy = sy - y0;
        const w00 = (1 - fx) * (1 - fy);
        const w10 = fx * (1 - fy);
        const w01 = (1 - fx) * fy;
        const w11 = fx * fy;

        const i00 = (y0 * sW + x0) * 4;
        const i10 = i00 + 4;
        const i01 = i00 + sW * 4;
        const i11 = i01 + 4;

        dst[dIdx] = srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11;
        dst[dIdx + 1] = srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11;
        dst[dIdx + 2] = srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11;
        dst[dIdx + 3] = 255;
      } else {
        dst[dIdx] = 255;
        dst[dIdx + 1] = 255;
        dst[dIdx + 2] = 255;
        dst[dIdx + 3] = 255;
      }
    }
  }

  warpedCtx.putImageData(outImgData, 0, 0);
  if (onProgress) onProgress(78);

  // Apply rotation & filter enhancement
  const finalCanvas = document.createElement('canvas');
  const fCtx = finalCanvas.getContext('2d');
  const rad = (rotation * Math.PI) / 180;
  const isSwapped = rotation === 90 || rotation === 270;
  finalCanvas.width = isSwapped ? outH : outW;
  finalCanvas.height = isSwapped ? outW : outH;

  fCtx.save();
  fCtx.translate(finalCanvas.width / 2, finalCanvas.height / 2);
  fCtx.rotate(rad);
  fCtx.drawImage(warpedCanvas, -outW / 2, -outH / 2);
  fCtx.restore();

  const enhancedData = fCtx.getImageData(0, 0, finalCanvas.width, finalCanvas.height);
  const px = enhancedData.data;

  let effBrightness = brightness;
  let effContrast = contrast;
  let satBoost = 1.0;

  if (filter === 'color_vivid') {
    effBrightness += 8;
    effContrast += 18;
    satBoost = 1.18;
  } else if (filter === 'color_natural') {
    effBrightness += 4;
    effContrast += 8;
    satBoost = 1.04;
  } else if (filter === 'magic') {
    effBrightness += 22;
    effContrast += 65;
  }

  const factor = (259 * (effContrast + 255)) / (255 * (259 - effContrast));

  for (let i = 0; i < px.length; i += 4) {
    let r = factor * (px[i] - 128) + 128 + effBrightness * 2.55;
    let g = factor * (px[i + 1] - 128) + 128 + effBrightness * 2.55;
    let b = factor * (px[i + 2] - 128) + 128 + effBrightness * 2.55;

    if (filter === 'color_vivid' || filter === 'color_natural') {
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      r = gray + (r - gray) * satBoost;
      g = gray + (g - gray) * satBoost;
      b = gray + (b - gray) * satBoost;
    } else if (filter === 'grayscale') {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      r = g = b = lum;
    } else if (filter === 'magic') {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum > 188) {
        r = g = b = 255;
      } else if (lum < 82) {
        r = g = b = Math.max(0, lum * 0.45);
      } else {
        r = g = b = lum;
      }
    }

    px[i] = Math.max(0, Math.min(255, r));
    px[i + 1] = Math.max(0, Math.min(255, g));
    px[i + 2] = Math.max(0, Math.min(255, b));
  }

  fCtx.putImageData(enhancedData, 0, 0);
  if (onProgress) onProgress(100);
  return finalCanvas.toDataURL('image/jpeg', 0.96);
}

// ============================================================================
// AUTO FACE DETECTION FOR PASSPORT PHOTO CROPPING
// ============================================================================

async function detectFaceFramingForPassport(srcDataUrl, targetAspect = 35 / 45) {
  const img = await loadImage(srcDataUrl);
  let faceBox = null;

  // 1. Try native Chromium/Edge FaceDetector API if supported
  if (typeof window !== 'undefined' && 'FaceDetector' in window) {
    try {
      const detector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 1 });
      const faces = await detector.detect(img);
      if (faces && faces.length > 0) {
        const b = faces[0].boundingBox;
        faceBox = {
          x: b.x / img.width,
          y: b.y / img.height,
          w: b.width / img.width,
          h: b.height / img.height,
        };
      }
    } catch {
      // Fall back to YCbCr skin-tone clustering
    }
  }

  // 2. Skin-tone YCbCr face-region detector fallback (works on all browsers)
  if (!faceBox) {
    const sw = 180;
    const sh = Math.max(120, Math.round((img.height / img.width) * sw));
    const c = document.createElement('canvas');
    c.width = sw;
    c.height = sh;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, sw, sh);
    const { data } = ctx.getImageData(0, 0, sw, sh);

    let minX = sw, maxX = 0, minY = sh, maxY = 0, skinCount = 0;
    let sumX = 0, sumY = 0;

    // Focus upper 75% of photo so hands/arms lower down don't pull the face center off
    const yLimit = Math.floor(sh * 0.78);
    for (let y = Math.floor(sh * 0.04); y < yLimit; y++) {
      for (let x = Math.floor(sw * 0.08); x < Math.floor(sw * 0.92); x++) {
        const idx = (y * sw + x) * 4;
        const r = data[idx], g = data[idx + 1], b = data[idx + 2];
        const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
        const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
        const isSkin =
          r > 65 && g > 35 && b > 20 &&
          r > g && r > b &&
          Math.abs(r - g) > 10 &&
          cr >= 133 && cr <= 178 &&
          cb >= 77 && cb <= 128;

        if (isSkin) {
          skinCount++;
          sumX += x;
          sumY += y;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (skinCount > 35) {
      const cx = sumX / skinCount / sw;
      const cy = sumY / skinCount / sh;
      const fw = Math.max(0.14, Math.min(0.65, (maxX - minX) / sw));
      const fh = Math.max(0.16, Math.min(0.65, (maxY - minY) / sh));
      faceBox = { x: cx - fw / 2, y: cy - fh / 2, w: fw, h: fh };
    }
  }

  if (!faceBox) {
    return { zoom: 1.25, offsetX: 0, offsetY: 6 };
  }

  // Official passport standard: head occupies ~58-68% of vertical frame height, eyes at ~42% from top
  const faceCenterX = faceBox.x + faceBox.w / 2;
  const faceCenterY = faceBox.y + faceBox.h * 0.46;

  const imgAspect = img.width / img.height;
  const baseCoversWidth = imgAspect < targetAspect;
  const desiredFaceHeightRatio = 0.52;
  const computedZoom = Math.max(
    1.0,
    Math.min(2.4, +(desiredFaceHeightRatio / Math.max(0.18, faceBox.h)).toFixed(2))
  );

  // Convert face center offset into Pan X / Pan Y percentages
  const shiftX = Math.round((0.5 - faceCenterX) * 100 * (baseCoversWidth ? computedZoom : computedZoom * 0.85));
  const shiftY = Math.round((0.43 - faceCenterY) * 100 * computedZoom);

  return {
    zoom: computedZoom,
    offsetX: Math.max(-40, Math.min(40, shiftX)),
    offsetY: Math.max(-40, Math.min(40, shiftY)),
  };
}

// ============================================================================
// AUTO BACKGROUND COLOR DETECTOR & HAIR-SAFE ALPHA MATTING ENGINE
// ============================================================================

async function detectDominantBackgroundHex(srcDataUrl) {
  const img = await loadImage(srcDataUrl);
  const w = 160;
  const h = Math.max(80, Math.round((img.height / img.width) * w));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);

  const { data } = ctx.getImageData(0, 0, w, h);
  const samples = [];

  const pushPx = (x, y) => {
    const idx = (y * w + x) * 4;
    if (data[idx + 3] > 200) {
      samples.push([data[idx], data[idx + 1], data[idx + 2]]);
    }
  };

  for (let x = 2; x < w - 2; x += 2) {
    pushPx(x, 2);
    pushPx(x, 5);
  }
  for (let y = 2; y < Math.floor(h * 0.65); y += 2) {
    pushPx(2, y);
    pushPx(5, y);
    pushPx(w - 3, y);
    pushPx(w - 6, y);
  }

  if (!samples.length) return '#ffffff';

  const buckets = new Map();
  for (const [r, g, b] of samples) {
    const key = `${r >> 4},${g >> 4},${b >> 4}`;
    const entry = buckets.get(key) || { count: 0, r: 0, g: 0, b: 0 };
    entry.count++;
    entry.r += r;
    entry.g += g;
    entry.b += b;
    buckets.set(key, entry);
  }

  let best = null;
  for (const entry of buckets.values()) {
    if (!best || entry.count > best.count) best = entry;
  }

  return rgbToHex(best.r / best.count, best.g / best.count, best.b / best.count);
}

async function extractForegroundCutout({
  fgDataUrl,
  keyColorHex = '#ffffff',
  tolerance = 34,
  softness = 16,
  protectInterior = true,
  defringeStrength = 0.85,
}) {
  const fgImg = await loadImage(fgDataUrl);
  const W = fgImg.width;
  const H = fgImg.height;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(fgImg, 0, 0);

  const imgData = ctx.getImageData(0, 0, W, H);
  const px = imgData.data;

  const { r: kr, g: kg, b: kb } = hexToRgb(keyColorHex);
  const [kL, ka, kbLab] = rgbToLab(kr, kg, kb);

  const total = W * H;
  const distMap = new Float32Array(total);

  for (let i = 0, p = 0; i < px.length; i += 4, p++) {
    const [L, a, b] = rgbToLab(px[i], px[i + 1], px[i + 2]);
    const dL = L - kL;
    const da = a - ka;
    const db = b - kbLab;
    distMap[p] = Math.sqrt(dL * dL * 0.72 + da * da * 1.25 + db * db * 1.25);
  }

  const connectedBg = new Uint8Array(total);
  if (protectInterior) {
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;
    const seedLimit = tolerance + softness * 0.65;

    const tryEnqueue = (x, y) => {
      const idx = y * W + x;
      if (!connectedBg[idx] && distMap[idx] <= seedLimit) {
        connectedBg[idx] = 1;
        queue[tail++] = idx;
      }
    };

    for (let x = 0; x < W; x++) {
      tryEnqueue(x, 0);
      tryEnqueue(x, H - 1);
    }
    for (let y = 0; y < H; y++) {
      tryEnqueue(0, y);
      tryEnqueue(W - 1, y);
    }

    while (head < tail) {
      const curr = queue[head++];
      const cx = curr % W;
      const cy = (curr - cx) / W;

      if (cx > 0) tryEnqueue(cx - 1, cy);
      if (cx < W - 1) tryEnqueue(cx + 1, cy);
      if (cy > 0) tryEnqueue(cx, cy - 1);
      if (cy < H - 1) tryEnqueue(cx, cy + 1);
    }
  } else {
    connectedBg.fill(1);
  }

  const nearBg = new Uint8Array(connectedBg);
  for (let pass = 0; pass < 3; pass++) {
    const prev = new Uint8Array(nearBg);
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const idx = y * W + x;
        if (prev[idx]) {
          nearBg[idx - 1] = 1;
          nearBg[idx + 1] = 1;
          nearBg[idx - W] = 1;
          nearBg[idx + W] = 1;
        }
      }
    }
  }

  const maxDist = Math.max(2, tolerance);
  const band = Math.max(2, softness);

  for (let i = 0, p = 0; i < px.length; i += 4, p++) {
    if (!nearBg[p]) {
      px[i + 3] = 255;
      continue;
    }

    const d = distMap[p];
    let alpha = 1;
    if (d <= maxDist) {
      alpha = 0;
    } else if (d < maxDist + band) {
      const t = (d - maxDist) / band;
      alpha = t * t * (3 - 2 * t);
    }

    if (alpha <= 0.01) {
      px[i + 3] = 0;
    } else if (alpha < 0.99 && defringeStrength > 0) {
      const effAlpha = Math.max(0.18, alpha);
      const unmix = defringeStrength * (1 - alpha);
      const trueR = (px[i] - unmix * kr) / (1 - unmix);
      const trueG = (px[i + 1] - unmix * kg) / (1 - unmix);
      const trueB = (px[i + 2] - unmix * kb) / (1 - unmix);

      px[i] = Math.max(0, Math.min(255, Math.round(trueR)));
      px[i + 1] = Math.max(0, Math.min(255, Math.round(trueG)));
      px[i + 2] = Math.max(0, Math.min(255, Math.round(trueB)));
      px[i + 3] = Math.round(effAlpha * 255);
    } else {
      px[i + 3] = Math.round(alpha * 255);
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}

async function compositeCutoutOnBackground({
  cutoutPngUrl,
  bgMode = 'color',
  bgColorHex = '#1d4ed8',
  bgImageDataUrl = null,
  fgScale = 1,
  fgOffsetX = 0,
  fgOffsetY = 0,
}) {
  const fgImg = await loadImage(cutoutPngUrl);
  const W = fgImg.width;
  const H = fgImg.height;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = W;
  outCanvas.height = H;
  const ctx = outCanvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (bgMode === 'image' && bgImageDataUrl) {
    const bgImg = await loadImage(bgImageDataUrl);
    const coverScale = Math.max(W / bgImg.width, H / bgImg.height);
    const bw = bgImg.width * coverScale;
    const bh = bgImg.height * coverScale;
    ctx.drawImage(bgImg, (W - bw) / 2, (H - bh) / 2, bw, bh);
  } else if (bgMode === 'color') {
    ctx.fillStyle = bgColorHex || '#1d4ed8';
    ctx.fillRect(0, 0, W, H);
  }

  const drawW = W * fgScale;
  const drawH = H * fgScale;
  const dx = (W - drawW) / 2 + fgOffsetX * W;
  const dy = (H - drawH) / 2 + fgOffsetY * H;

  ctx.drawImage(fgImg, dx, dy, drawW, drawH);

  if (bgMode === 'transparent') {
    return outCanvas.toDataURL('image/png');
  }
  return outCanvas.toDataURL('image/jpeg', 0.96);
}

async function cleanSignatureImage(srcDataUrl, threshold = 165, inkDarkness = 35, transparent = true) {
  const img = await loadImage(srcDataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;

  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (lum > threshold) {
      if (transparent) {
        d[i + 3] = 0;
      } else {
        d[i] = 255;
        d[i + 1] = 255;
        d[i + 2] = 255;
        d[i + 3] = 255;
      }
    } else {
      const factor = Math.max(0, 1 - inkDarkness / 100);
      d[i] = Math.round(d[i] * factor);
      d[i + 1] = Math.round(d[i + 1] * factor);
      d[i + 2] = Math.round(d[i + 2] * factor);
      d[i + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}

async function appendNormalizedA4Page(outPdfDoc, srcPdfDoc, pageIndex, rotationDeg = 0, marginPt = 24) {
  const embeddedPage = await outPdfDoc.embedPage(srcPdfDoc.getPages()[pageIndex]);
  const a4Page = outPdfDoc.addPage([A4_WIDTH, A4_HEIGHT]);
  const origW = embeddedPage.width;
  const origH = embeddedPage.height;

  const availW = Math.max(100, A4_WIDTH - marginPt * 2);
  const availH = Math.max(100, A4_HEIGHT - marginPt * 2);

  const scale = Math.min(1, availW / origW, availH / origH);
  const drawW = origW * scale;
  const drawH = origH * scale;

  const x = (A4_WIDTH - drawW) / 2;
  const y = (A4_HEIGHT - drawH) / 2;

  a4Page.drawPage(embeddedPage, {
    x,
    y,
    width: drawW,
    height: drawH,
  });

  if (rotationDeg) {
    a4Page.setRotation(degrees(rotationDeg % 360));
  }
}

async function appendImageAsA4Page(outPdfDoc, imgDataUrl, marginPt = 24) {
  const isPng = imgDataUrl.startsWith('data:image/png');
  const bytes = dataURLToUint8Array(imgDataUrl);
  const img = isPng ? await outPdfDoc.embedPng(bytes) : await outPdfDoc.embedJpg(bytes);
  const a4Page = outPdfDoc.addPage([A4_WIDTH, A4_HEIGHT]);

  const availW = Math.max(100, A4_WIDTH - marginPt * 2);
  const availH = Math.max(100, A4_HEIGHT - marginPt * 2);

  const scale = Math.min(availW / img.width, availH / img.height);
  const drawW = img.width * scale;
  const drawH = img.height * scale;

  a4Page.drawImage(img, {
    x: (A4_WIDTH - drawW) / 2,
    y: (A4_HEIGHT - drawH) / 2,
    width: drawW,
    height: drawH,
  });
}

// ============================================================================
// CIRCULAR PERCENTAGE LOADING SPINNER, TOAST & PREVIEW MODAL
// ============================================================================

const CircularProgressOverlay = ({ active, percent = 0, label = 'Processing...' }) => {
  if (!active) return null;
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const radius = 32;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl px-7 py-6 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col items-center gap-3 max-w-xs w-full">
        <div className="relative w-20 h-20 flex items-center justify-center">
          <svg className="w-20 h-20 -rotate-90" viewBox="0 0 80 80">
            <circle
              cx="40"
              cy="40"
              r={radius}
              stroke="currentColor"
              strokeWidth="6"
              fill="transparent"
              className="text-slate-200 dark:text-slate-800"
            />
            <circle
              cx="40"
              cy="40"
              r={radius}
              stroke="currentColor"
              strokeWidth="6"
              fill="transparent"
              strokeDasharray={circumference}
              strokeDashoffset={offset}
              strokeLinecap="round"
              className="text-indigo-600 dark:text-indigo-400 transition-all duration-150"
            />
          </svg>
          <span className="absolute text-sm font-extrabold text-slate-900 dark:text-slate-100">
            {clamped}%
          </span>
        </div>
        <div className="text-xs font-bold text-center text-slate-700 dark:text-slate-300">
          {label}
        </div>
      </div>
    </div>
  );
};

const ToastContainer = ({ toasts, removeToast }) => (
  <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
    {toasts.map((t) => (
      <div
        key={t.id}
        className={`pointer-events-auto flex items-center justify-between gap-3 px-4 py-3 rounded-xl shadow-lg border text-sm font-medium backdrop-blur-md transition-all ${
          t.type === 'error'
            ? 'bg-red-600/95 text-white border-red-500'
            : t.type === 'success'
            ? 'bg-emerald-600/95 text-white border-emerald-500'
            : 'bg-slate-900/95 text-white border-slate-700'
        }`}
      >
        <div className="flex items-center gap-2">
          {t.type === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0" />
          ) : t.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <Info className="w-4 h-4 shrink-0" />
          )}
          <span>{t.message}</span>
        </div>
        <button
          onClick={() => removeToast(t.id)}
          className="opacity-75 hover:opacity-100 p-1 cursor-pointer"
          aria-label="Dismiss notification"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    ))}
  </div>
);

const PreviewModal = ({ preview, onClose, onConfirmDownload }) => {
  const [pdfPageCanvases, setPdfPageCanvases] = useState([]);
  const [isRenderingPdf, setIsRenderingPdf] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function renderPdfPages() {
      if (!preview || preview.kind !== 'pdf' || !preview.blob) {
        setPdfPageCanvases([]);
        return;
      }

      setIsRenderingPdf(true);
      try {
        const buffer = await preview.blob.arrayBuffer();
        const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
        const doc = await loadingTask.promise;
        const rendered = [];

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
          if (cancelled) return;
          const page = await doc.getPage(pageNum);
          const viewport = page.getViewport({ scale: 1.25 * dpr });
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(viewport.width);
          canvas.height = Math.round(viewport.height);
          canvas.style.width = '100%';
          canvas.style.height = 'auto';

          const ctx = canvas.getContext('2d');
          await page.render({ canvasContext: ctx, viewport }).promise;
          rendered.push({
            pageNum,
            dataUrl: canvas.toDataURL('image/jpeg', 0.92),
          });
        }

        if (!cancelled) {
          setPdfPageCanvases(rendered);
        }
      } catch (err) {
        console.error('Mobile PDF preview render error:', err);
        if (!cancelled) setPdfPageCanvases([]);
      } finally {
        if (!cancelled) setIsRenderingPdf(false);
      }
    }

    renderPdfPages();
    return () => {
      cancelled = true;
    };
  }, [preview]);

  if (!preview) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-3xl w-full max-h-[90vh] flex flex-col border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-base">Pre-Download Preview — {preview.filename}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {preview.subtitle || `Size: ${formatBytes(preview.blob.size)}`}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-auto p-4 bg-slate-100 dark:bg-slate-950 flex flex-col items-center gap-4 min-h-[320px]">
          {preview.kind === 'pdf' ? (
            isRenderingPdf ? (
              <div className="my-auto text-xs font-bold text-slate-600 dark:text-slate-300">
                Rendering PDF pages for preview...
              </div>
            ) : pdfPageCanvases.length > 0 ? (
              pdfPageCanvases.map((pg) => (
                <div key={pg.pageNum} className="w-full max-w-xl space-y-1">
                  <div className="text-[11px] font-bold text-slate-500">Page {pg.pageNum}</div>
                  <img
                    src={pg.dataUrl}
                    alt={`PDF Page ${pg.pageNum}`}
                    className="w-full h-auto rounded-xl border border-slate-300 dark:border-slate-800 bg-white shadow-sm"
                  />
                </div>
              ))
            ) : (
              <div className="my-auto text-xs font-semibold text-rose-600">
                Could not render preview. Click Download Now to open the PDF directly.
              </div>
            )
          ) : (
            <img
              src={preview.url}
              alt="Output Preview"
              className="max-h-[60vh] w-auto object-contain rounded-xl shadow-md border border-slate-300 dark:border-slate-800"
            />
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-end gap-2.5 bg-white dark:bg-slate-900">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold cursor-pointer"
          >
            Back to Edit
          </button>
          <button
            onClick={() => {
              onConfirmDownload(preview.blob, preview.filename);
              onClose();
            }}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Download Now
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// MODULE 1: MICROSOFT LENS-STYLE LIVE RED-BORDER & PERSPECTIVE CAMERA SCANNER
// ============================================================================

const ScannerModule = ({ notify, onAddToBatch, openPreview, setGlobalLoader }) => {
  const [pages, setPages] = useState([]);
  const [activePageId, setActivePageId] = useState(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [facingMode, setFacingMode] = useState('environment');
  const [a4Format, setA4Format] = useState(true);
  const [pdfFilename, setPdfFilename] = useState('Scanned_Document');
  const [isExporting, setIsExporting] = useState(false);
  const [dragIdx, setDragIdx] = useState(null);

  // Live dynamic red-border quadrilateral corners [TL, TR, BR, BL]
  const [liveQuad, setLiveQuad] = useState([
    { x: 0.14, y: 0.1 },
    { x: 0.86, y: 0.1 },
    { x: 0.86, y: 0.9 },
    { x: 0.14, y: 0.9 },
  ]);
  const [draggingCornerIdx, setDraggingCornerIdx] = useState(null);

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const liveContainerRef = useRef(null);
  const activeStageRef = useRef(null);
  const fileInputRef = useRef(null);

  const activePage = useMemo(
    () => pages.find((p) => p.id === activePageId) || null,
    [pages, activePageId]
  );

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  const startCamera = useCallback(
    async (mode = facingMode) => {
      try {
        stopCamera();
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          notify('Camera API unavailable in this browser. Use Upload Photos instead.', 'error');
          return;
        }
        setGlobalLoader({ active: true, percent: 35, label: 'Starting camera lens...' });
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: mode,
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
        streamRef.current = stream;
        setCameraActive(true);
        setTimeout(() => {
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
          }
          setGlobalLoader({ active: false, percent: 100, label: '' });
        }, 120);
      } catch (err) {
        setGlobalLoader({ active: false, percent: 0, label: '' });
        notify('Camera permission denied or unavailable. Upload photos directly instead.', 'error');
      }
    },
    [facingMode, notify, stopCamera, setGlobalLoader]
  );

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  // Real-time Microsoft Lens-style red border quad tracking while camera is active
  useEffect(() => {
    if (!cameraActive) return;
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 240;
    probeCanvas.height = 180;
    const probeCtx = probeCanvas.getContext('2d');

    const timer = setInterval(() => {
      const video = videoRef.current;
      if (!video || video.readyState < 2) return;
      probeCtx.drawImage(video, 0, 0, probeCanvas.width, probeCanvas.height);
      const detected = detectDocumentQuadFromCanvas(probeCanvas);
      // Smoothly interpolate red border corners so tracking feels fluid and jitter-free
      setLiveQuad((prev) =>
        prev.map((pt, idx) => ({
          x: +(pt.x * 0.55 + detected[idx].x * 0.45).toFixed(4),
          y: +(pt.y * 0.55 + detected[idx].y * 0.45).toFixed(4),
        }))
      );
    }, 240);

    return () => clearInterval(timer);
  }, [cameraActive]);

  const toggleFacingMode = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    if (cameraActive) startCamera(next);
  };

  const addNewPageFromDataUrl = async (rawUrl, presetQuad = null) => {
    setGlobalLoader({ active: true, percent: 8, label: 'Detecting document edges & straightening...' });
    try {
      const img = await loadImage(rawUrl);
      let quad = presetQuad;
      if (!quad) {
        const probe = document.createElement('canvas');
        probe.width = 280;
        probe.height = Math.max(180, Math.round((img.height / img.width) * 280));
        probe.getContext('2d').drawImage(img, 0, 0, probe.width, probe.height);
        quad = detectDocumentQuadFromCanvas(probe);
      }

      const defaultOpts = {
        filter: 'color_vivid',
        brightness: 4,
        contrast: 10,
        rotation: 0,
        quad,
        showQuadAdjust: false,
      };

      const processedUrl = await perspectiveDewarpAndEnhance(
        rawUrl,
        quad,
        defaultOpts,
        (pct) => setGlobalLoader({ active: true, percent: pct, label: 'Straightening tilted perspective...' })
      );

      const id = `scan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const newPage = {
        id,
        rawUrl,
        processedUrl,
        ...defaultOpts,
      };
      setPages((prev) => [...prev, newPage]);
      setActivePageId(id);
      notify('Captured inside red border & perspective-straightened!', 'success');
    } catch (e) {
      notify('Failed to process scanned image.', 'error');
    } finally {
      setGlobalLoader({ active: false, percent: 100, label: '' });
    }
  };

  const captureFrame = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.96);
    addNewPageFromDataUrl(dataUrl, liveQuad);
  };

  const handleFileUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    for (let idx = 0; idx < files.length; idx++) {
      const file = files[idx];
      if (!file.type.startsWith('image/')) continue;
      setGlobalLoader({
        active: true,
        percent: Math.round(((idx + 0.2) / files.length) * 100),
        label: `Uploading & scanning image ${idx + 1} of ${files.length}...`,
      });
      const dataUrl = await new Promise((res) => {
        const reader = new FileReader();
        reader.onload = () => res(reader.result);
        reader.readAsDataURL(file);
      });
      await addNewPageFromDataUrl(dataUrl, null);
    }
    e.target.value = '';
  };

  const updateActivePageSettings = async (patch) => {
    if (!activePage) return;
    const updatedOpts = {
      filter: patch.filter !== undefined ? patch.filter : activePage.filter,
      brightness: patch.brightness !== undefined ? patch.brightness : activePage.brightness,
      contrast: patch.contrast !== undefined ? patch.contrast : activePage.contrast,
      rotation: patch.rotation !== undefined ? patch.rotation : activePage.rotation,
      quad: patch.quad !== undefined ? patch.quad : activePage.quad,
      showQuadAdjust: patch.showQuadAdjust !== undefined ? patch.showQuadAdjust : activePage.showQuadAdjust,
    };

    if (patch.showQuadAdjust !== undefined && Object.keys(patch).length === 1) {
      setPages((prev) =>
        prev.map((p) => (p.id === activePage.id ? { ...p, showQuadAdjust: patch.showQuadAdjust } : p))
      );
      return;
    }

    setGlobalLoader({ active: true, percent: 25, label: 'Applying perspective & color adjustments...' });
    try {
      const processedUrl = await perspectiveDewarpAndEnhance(
        activePage.rawUrl,
        updatedOpts.quad,
        updatedOpts,
        (pct) => setGlobalLoader({ active: true, percent: pct, label: 'Rendering straightened page...' })
      );
      setPages((prev) =>
        prev.map((p) => (p.id === activePage.id ? { ...p, ...updatedOpts, processedUrl } : p))
      );
    } finally {
      setGlobalLoader({ active: false, percent: 100, label: '' });
    }
  };

  const handleCornerDragMove = (e, containerEl, isLive) => {
    if (draggingCornerIdx === null || !containerEl) return;
    const rect = containerEl.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    const nx = Math.max(0.01, Math.min(0.99, +((clientX - rect.left) / rect.width).toFixed(4)));
    const ny = Math.max(0.01, Math.min(0.99, +((clientY - rect.top) / rect.height).toFixed(4)));

    if (isLive) {
      setLiveQuad((prev) =>
        prev.map((pt, idx) => (idx === draggingCornerIdx ? { x: nx, y: ny } : pt))
      );
    } else if (activePage) {
      const nextQuad = activePage.quad.map((pt, idx) =>
        idx === draggingCornerIdx ? { x: nx, y: ny } : pt
      );
      setPages((prev) =>
        prev.map((p) => (p.id === activePage.id ? { ...p, quad: nextQuad } : p))
      );
    }
  };

  const handleCornerDragEnd = async (isLive) => {
    if (draggingCornerIdx === null) return;
    setDraggingCornerIdx(null);
    if (!isLive && activePage) {
      await updateActivePageSettings({ quad: activePage.quad });
    }
  };

  const applyFilterToAll = async () => {
    if (!activePage || pages.length <= 1) return;
    setGlobalLoader({ active: true, percent: 10, label: 'Enhancing all scanned pages...' });
    try {
      const updated = [];
      for (let i = 0; i < pages.length; i++) {
        const p = pages[i];
        setGlobalLoader({
          active: true,
          percent: Math.round(((i + 0.5) / pages.length) * 100),
          label: `Processing page ${i + 1} of ${pages.length}...`,
        });
        const opts = {
          filter: activePage.filter,
          brightness: activePage.brightness,
          contrast: activePage.contrast,
          rotation: p.rotation,
          quad: p.quad,
        };
        const processedUrl = await perspectiveDewarpAndEnhance(p.rawUrl, p.quad, opts);
        updated.push({ ...p, ...opts, processedUrl });
      }
      setPages(updated);
      notify('Applied settings to all scanned pages!', 'success');
    } finally {
      setGlobalLoader({ active: false, percent: 100, label: '' });
    }
  };

  const movePage = (index, direction) => {
    const target = index + direction;
    if (target < 0 || target >= pages.length) return;
    const copy = [...pages];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    setPages(copy);
  };

  const reorderPagesByDrop = (fromIdx, toIdx) => {
    if (fromIdx === null || fromIdx === toIdx || toIdx < 0 || toIdx >= pages.length) return;
    const copy = [...pages];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    setPages(copy);
  };

  const deletePage = (id) => {
    setPages((prev) => {
      const filtered = prev.filter((p) => p.id !== id);
      if (activePageId === id) {
        setActivePageId(filtered.length ? filtered[filtered.length - 1].id : null);
      }
      return filtered;
    });
  };

  const buildScannedPdfBlob = async () => {
    const pdfDoc = await PDFDocument.create();
    for (let i = 0; i < pages.length; i++) {
      setGlobalLoader({
        active: true,
        percent: Math.round(((i + 0.5) / pages.length) * 95),
        label: `Building PDF page ${i + 1} of ${pages.length}...`,
      });
      const page = pages[i];
      if (a4Format) {
        await appendImageAsA4Page(pdfDoc, page.processedUrl, 24);
      } else {
        const imgBytes = dataURLToUint8Array(page.processedUrl);
        const embeddedImg = await pdfDoc.embedJpg(imgBytes);
        const { width, height } = embeddedImg.scale(1);
        const pdfPage = pdfDoc.addPage([width, height]);
        pdfPage.drawImage(embeddedImg, { x: 0, y: 0, width, height });
      }
    }
    const pdfBytes = await pdfDoc.save();
    return new Blob([pdfBytes], { type: 'application/pdf' });
  };

  const handleExportAction = async (mode) => {
    if (!pages.length) {
      notify('Scan or upload at least one page first.', 'error');
      return;
    }
    setIsExporting(true);
    setGlobalLoader({ active: true, percent: 10, label: 'Generating high-resolution PDF...' });
    try {
      const blob = await buildScannedPdfBlob();
      const cleanName = `${(pdfFilename.trim() || 'Scanned_Document').replace(/\.pdf$/i, '')}.pdf`;
      if (mode === 'zip') {
        onAddToBatch(blob, cleanName);
      } else if (mode === 'preview') {
        openPreview({
          kind: 'pdf',
          url: URL.createObjectURL(blob),
          blob,
          filename: cleanName,
          subtitle: `${pages.length} page(s) • ${a4Format ? 'Normalized A4' : 'Native Ratio'} • ${formatBytes(blob.size)}`,
        });
      } else {
        downloadBlob(blob, cleanName);
        notify(`Downloaded "${cleanName}" (${pages.length} pages)!`, 'success');
      }
    } catch (err) {
      console.error(err);
      notify('Error creating PDF document.', 'error');
    } finally {
      setIsExporting(false);
      setGlobalLoader({ active: false, percent: 100, label: '' });
    }
  };

  const renderRedQuadSvg = (quad, onCornerDown) => {
    const ptsStr = quad.map((p) => `${p.x * 100},${p.y * 100}`).join(' ');
    return (
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full pointer-events-none"
      >
        <polygon
          points={ptsStr}
          fill="rgba(239, 68, 68, 0.14)"
          stroke="#ef4444"
          strokeWidth="0.75"
          vectorEffect="non-scaling-stroke"
        />
        {quad.map((pt, i) => (
          <circle
            key={i}
            cx={pt.x * 100}
            cy={pt.y * 100}
            r="2.1"
            fill="#ef4444"
            stroke="#ffffff"
            strokeWidth="0.5"
            className="pointer-events-auto cursor-grab active:cursor-grabbing"
            onMouseDown={(e) => {
              e.stopPropagation();
              onCornerDown(i);
            }}
            onTouchStart={(e) => {
              e.stopPropagation();
              onCornerDown(i);
            }}
          />
        ))}
      </svg>
    );
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <ScanLine className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            Smart Lens Scanner (Live Red Border & Perspective Straightener)
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Tracks document borders in red in real time—captures everything inside the red frame and straightens tilted pages like Microsoft Lens.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-slate-100 dark:bg-slate-800 rounded-xl px-3 py-2 border border-slate-300 dark:border-slate-700">
            <FileText className="w-4 h-4 text-slate-500 mr-2 shrink-0" />
            <input
              type="text"
              value={pdfFilename}
              onChange={(e) => setPdfFilename(e.target.value)}
              placeholder="Output PDF Name"
              className="bg-transparent text-sm font-medium focus:outline-none w-32 sm:w-40"
            />
            <span className="text-xs font-semibold text-slate-500">.pdf</span>
          </div>

          <button
            onClick={() => handleExportAction('preview')}
            disabled={!pages.length || isExporting}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 disabled:opacity-50 text-xs font-bold transition cursor-pointer"
          >
            <Eye className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            Preview
          </button>

          <button
            onClick={() => handleExportAction('download')}
            disabled={!pages.length || isExporting}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold text-sm shadow-sm transition cursor-pointer"
          >
            <Download className="w-4 h-4" />
            {isExporting ? 'Building...' : `Save PDF (${pages.length})`}
          </button>

          {pages.length > 0 && (
            <button
              onClick={() => handleExportAction('zip')}
              disabled={isExporting}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-xs font-bold transition cursor-pointer"
              title="Add to Customer Batch ZIP"
            >
              <PackagePlus className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              + ZIP
            </button>
          )}
        </div>
      </div>

      {/* Vertical Stack: Camera / Workspace first, then vertical Scanned Pages list below */}
      <div className="space-y-6">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5 bg-white dark:bg-slate-900 p-3 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              {!cameraActive ? (
                <button
                  onClick={() => startCamera()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm transition cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  Open Camera
                </button>
              ) : (
                <>
                  <button
                    onClick={captureFrame}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold shadow-md transition cursor-pointer"
                  >
                    <Aperture className="w-4 h-4" />
                    Capture Red Frame
                  </button>
                  <button
                    onClick={toggleFacingMode}
                    className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Flip
                  </button>
                  <button
                    onClick={stopCamera}
                    className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    <VideoOff className="w-3.5 h-3.5" />
                    Close
                  </button>
                </>
              )}

              <button
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs sm:text-sm font-semibold transition cursor-pointer"
              >
                <ImagePlus className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                Upload Photos
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={handleFileUpload}
                className="hidden"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={a4Format}
                  onChange={(e) => setA4Format(e.target.checked)}
                  className="rounded accent-indigo-600"
                />
                A4 Pages
              </label>
            </div>
          </div>

          {cameraActive ? (
            <div
              ref={liveContainerRef}
              onMouseMove={(e) => handleCornerDragMove(e, liveContainerRef.current, true)}
              onMouseUp={() => handleCornerDragEnd(true)}
              onTouchMove={(e) => handleCornerDragMove(e, liveContainerRef.current, true)}
              onTouchEnd={() => handleCornerDragEnd(true)}
              className="relative rounded-2xl overflow-hidden bg-slate-950 border-2 border-rose-500/80 shadow-xl aspect-video flex items-center justify-center select-none"
            >
              <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-fill" />
              {renderRedQuadSvg(liveQuad, (idx) => setDraggingCornerIdx(idx))}
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 pointer-events-none">
                <span className="bg-slate-950/85 text-rose-300 text-xs font-bold px-3.5 py-1.5 rounded-full border border-rose-500/50 shadow">
                  Dynamic Red Border Active — Everything inside red lines is captured & straightened
                </span>
              </div>
            </div>
          ) : activePage ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { id: 'color_vivid', label: 'Color Vivid (Default)' },
                    { id: 'color_natural', label: 'Color Natural' },
                    { id: 'grayscale', label: 'Grayscale' },
                    { id: 'magic', label: 'Doc B&W' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      onClick={() => updateActivePageSettings({ filter: f.id })}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        activePage.filter === f.id
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() =>
                      updateActivePageSettings({ showQuadAdjust: !activePage.showQuadAdjust })
                    }
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                      activePage.showQuadAdjust
                        ? 'bg-rose-600 text-white border-rose-600'
                        : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                    }`}
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    {activePage.showQuadAdjust ? 'Done Adjusting Red Corners' : 'Adjust Red Corners'}
                  </button>
                  <button
                    onClick={() =>
                      updateActivePageSettings({
                        rotation: (activePage.rotation + 90) % 360,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-xs font-semibold cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    Rotate 90°
                  </button>
                  {pages.length > 1 && (
                    <button
                      onClick={applyFilterToAll}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 text-xs font-semibold hover:bg-indigo-100 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Apply to All
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-200/70 dark:border-slate-800">
                <div>
                  <div className="flex justify-between text-xs font-medium mb-1">
                    <span>Brightness</span>
                    <span>{activePage.brightness > 0 ? `+${activePage.brightness}` : activePage.brightness}</span>
                  </div>
                  <input
                    type="range"
                    min="-50"
                    max="50"
                    value={activePage.brightness}
                    onChange={(e) => updateActivePageSettings({ brightness: Number(e.target.value) })}
                    className="w-full accent-indigo-600 cursor-pointer"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs font-medium mb-1">
                    <span>Contrast / Clarity</span>
                    <span>{activePage.contrast > 0 ? `+${activePage.contrast}` : activePage.contrast}</span>
                  </div>
                  <input
                    type="range"
                    min="-50"
                    max="70"
                    value={activePage.contrast}
                    onChange={(e) => updateActivePageSettings({ contrast: Number(e.target.value) })}
                    className="w-full accent-indigo-600 cursor-pointer"
                  />
                </div>
              </div>

              <div
                ref={activeStageRef}
                onMouseMove={(e) => handleCornerDragMove(e, activeStageRef.current, false)}
                onMouseUp={() => handleCornerDragEnd(false)}
                onTouchMove={(e) => handleCornerDragMove(e, activeStageRef.current, false)}
                onTouchEnd={() => handleCornerDragEnd(false)}
                className="relative bg-slate-100 dark:bg-slate-950 rounded-xl p-4 flex items-center justify-center min-h-[380px] max-h-[580px] overflow-auto border border-slate-200 dark:border-slate-800 select-none"
              >
                {activePage.showQuadAdjust ? (
                  <div className="relative inline-block">
                    <img
                      src={activePage.rawUrl}
                      alt="Adjust Perspective Corners"
                      draggable={false}
                      className="max-h-[500px] w-auto object-contain rounded shadow-md"
                    />
                    {renderRedQuadSvg(activePage.quad, (idx) => setDraggingCornerIdx(idx))}
                  </div>
                ) : (
                  <img
                    src={activePage.processedUrl}
                    alt="Straightened Page Preview"
                    className="max-h-[500px] w-auto object-contain rounded shadow-md border border-slate-200 dark:border-slate-800"
                  />
                )}
              </div>
            </div>
          ) : (
            <div
              onClick={() => fileInputRef.current?.click()}
              className="cursor-pointer bg-white dark:bg-slate-900 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-indigo-500 p-12 text-center transition flex flex-col items-center justify-center min-h-[340px] shadow-sm"
            >
              <div className="w-16 h-16 rounded-2xl bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mb-4">
                <Scan className="w-8 h-8" />
              </div>
              <h3 className="text-lg font-bold mb-1">Start Smart Lens Page Scanning</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md">
                Open your camera for real-time red border tracking or upload tilted photos—pages are perspective-straightened in full color.
              </p>
            </div>
          )}
        </div>

        {/* Vertical Stacked Scanned Pages Queue */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm flex flex-col">
          <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-200 dark:border-slate-800">
            <h3 className="font-bold text-sm flex items-center gap-2">
              <Layers className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              Scanned Pages Vertical List ({pages.length})
            </h3>
            {pages.length > 0 && (
              <button
                onClick={() => {
                  setPages([]);
                  setActivePageId(null);
                }}
                className="text-xs text-rose-600 hover:underline font-semibold cursor-pointer"
              >
                Clear All
              </button>
            )}
          </div>

          {pages.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center py-8 text-slate-500">
              <Files className="w-9 h-9 mb-2 opacity-40" />
              <p className="text-xs">No pages scanned yet.</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {pages.map((p, idx) => (
                <div
                  key={p.id}
                  draggable
                  onDragStart={() => setDragIdx(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    reorderPagesByDrop(dragIdx, idx);
                    setDragIdx(null);
                  }}
                  onClick={() => setActivePageId(p.id)}
                  className={`flex items-center gap-3.5 p-3 rounded-xl border cursor-grab active:cursor-grabbing transition ${
                    p.id === activePageId
                      ? 'border-indigo-500 bg-indigo-50/60 dark:bg-indigo-950/30'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <GripVertical className="w-4 h-4 text-slate-400 shrink-0" />
                  <img
                    src={p.processedUrl}
                    alt={`Page ${idx + 1}`}
                    className="w-16 h-20 object-cover rounded-lg border border-slate-200 dark:border-slate-700 bg-white shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold">Page {idx + 1}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      Perspective Straightened • {p.filter.replace('_', ' ')} • {p.rotation}°
                    </div>
                  </div>
                  <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => movePage(idx, -1)}
                      disabled={idx === 0}
                      className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30 cursor-pointer"
                      title="Move Up"
                    >
                      <ChevronUp className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => movePage(idx, 1)}
                      disabled={idx === pages.length - 1}
                      className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30 cursor-pointer"
                      title="Move Down"
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => deletePage(p.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      title="Delete Page"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// MODULE 2: TRUE SEJDA-STYLE ONLINE PDF EDITOR
// ============================================================================

const PDFEditorModule = ({ notify, onAddToBatch, openPreview, setGlobalLoader }) => {
  const [pdfBytes, setPdfBytes] = useState(null);
  const [pdfDocProxy, setPdfDocProxy] = useState(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [scale, setScale] = useState(1.35);
  const [fileName, setFileName] = useState('Edited_Document');

  // Sejda Smart Mode: 'smart_form' (auto-detects existing text, checkboxes, PAN/mobile comb grids)
  const [tool, setTool] = useState('smart_form');
  const [fontFamily, setFontFamily] = useState('helvetica');
  const [toolColor, setToolColor] = useState('#1e293b');
  const [fontSize, setFontSize] = useState(14);
  const [isBold, setIsBold] = useState(false);
  const [isItalic, setIsItalic] = useState(false);
  const [strokeWidth, setStrokeWidth] = useState(3);

  const [annotations, setAnnotations] = useState({});
  const [selectedAnnId, setSelectedAnnId] = useState(null);
  const [extractedTextItems, setExtractedTextItems] = useState([]);
  const [hoveredBox, setHoveredBox] = useState(null);
  const [isExporting, setIsExporting] = useState(false);

  const [showSigModal, setShowSigModal] = useState(false);
  const [sigModalTab, setSigModalTab] = useState('draw');
  const [uploadedSigRaw, setUploadedSigRaw] = useState(null);
  const [uploadedSigClean, setUploadedSigClean] = useState(null);
  const [sigCleanThreshold, setSigCleanThreshold] = useState(165);
  const sigCanvasRef = useRef(null);
  const sigUploadInputRef = useRef(null);
  const [isDrawingSig, setIsDrawingSig] = useState(false);

  const pdfCanvasRef = useRef(null);
  const overlayCanvasRef = useRef(null);
  const [canvasDims, setCanvasDims] = useState({ width: 650, height: 850 });

  const interactionRef = useRef({
    mode: null,
    startX: 0,
    startY: 0,
    currentItem: null,
    dragOffsetX: 0,
    dragOffsetY: 0,
  });

  const fileInputRef = useRef(null);
  const imageInsertInputRef = useRef(null);

  const handlePdfUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setGlobalLoader({ active: true, percent: 20, label: 'Loading high-resolution PDF...' });
    try {
      const buffer = await file.arrayBuffer();
      setGlobalLoader({ active: true, percent: 55, label: 'Parsing PDF fonts & form structure...' });
      const uint8 = new Uint8Array(buffer);
      setPdfBytes(uint8);
      setFileName(`${file.name.replace(/\.pdf$/i, '')}_edited`);

      const loadingTask = pdfjsLib.getDocument({ data: uint8.slice() });
      const doc = await loadingTask.promise;
      setGlobalLoader({ active: true, percent: 90, label: 'Rendering ultra-sharp canvas...' });
      setPdfDocProxy(doc);
      setNumPages(doc.numPages);
      setCurrentPage(1);
      setAnnotations({});
      setSelectedAnnId(null);
      notify(`Loaded "${file.name}" (${doc.numPages} pages) at full Retina sharpness`, 'success');
    } catch (err) {
      console.error(err);
      notify('Failed to load PDF file.', 'error');
    } finally {
      setGlobalLoader({ active: false, percent: 100, label: '' });
    }
    e.target.value = '';
  };

  // High-DPI Retina rendering + extraction of existing PDF text boxes & fonts for Sejda click-to-edit
  useEffect(() => {
    let cancelled = false;
    async function renderPageAndExtractFonts() {
      if (!pdfDocProxy || !pdfCanvasRef.current) return;
      const page = await pdfDocProxy.getPage(currentPage);
      if (cancelled) return;

      const cssViewport = page.getViewport({ scale });
      const dpr = Math.max(window.devicePixelRatio || 1, 2.25);
      const renderViewport = page.getViewport({ scale: scale * dpr });

      const canvas = pdfCanvasRef.current;
      const ctx = canvas.getContext('2d');
      canvas.width = Math.round(renderViewport.width);
      canvas.height = Math.round(renderViewport.height);
      canvas.style.width = `${cssViewport.width}px`;
      canvas.style.height = `${cssViewport.height}px`;
      setCanvasDims({ width: cssViewport.width, height: cssViewport.height });

      await page.render({ canvasContext: ctx, viewport: renderViewport }).promise;
      if (cancelled) return;

      // Extract existing PDF text spans with exact normalized bounding boxes and font metadata
      const textContent = await page.getTextContent();
      const styles = textContent.styles || {};
      const baseViewport = page.getViewport({ scale: 1 });
      const pW = baseViewport.width;
      const pH = baseViewport.height;

      const spans = [];
      for (const item of textContent.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        const tx = item.transform;
        const fontHeightPt = Math.max(8, Math.hypot(tx[2], tx[3]));
        const xPt = tx[4];
        const yTopPt = pH - tx[5] - fontHeightPt * 0.85;
        const wPt = Math.max(12, item.width || item.str.length * fontHeightPt * 0.52);

        const styleObj = styles[item.fontName] || {};
        const rawFontName = `${item.fontName || ''} ${styleObj.fontFamily || ''}`;
        const mappedFont = mapPdfInternalFontToCatalog(rawFontName);

        spans.push({
          str: item.str,
          x: xPt / pW,
          y: yTopPt / pH,
          w: wPt / pW,
          h: (fontHeightPt * 1.25) / pH,
          fontSizePt: Math.round(fontHeightPt),
          ...mappedFont,
        });
      }
      setExtractedTextItems(spans);
    }
    renderPageAndExtractFonts();
    return () => {
      cancelled = true;
    };
  }, [pdfDocProxy, currentPage, scale]);

  const drawOverlay = useCallback(
    (tempItem = null) => {
      const canvas = overlayCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      const W = canvas.width;
      const H = canvas.height;
      ctx.clearRect(0, 0, W, H);

      // Draw Sejda smart-hover highlight on detected boxes or editable text spans
      if (hoveredBox) {
        ctx.save();
        ctx.strokeStyle = hoveredBox.kind === 'text_span' ? '#0284c7' : '#4f46e5';
        ctx.fillStyle =
          hoveredBox.kind === 'text_span'
            ? 'rgba(2, 132, 199, 0.08)'
            : 'rgba(79, 70, 229, 0.1)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.fillRect(hoveredBox.x * W, hoveredBox.y * H, hoveredBox.w * W, hoveredBox.h * H);
        ctx.strokeRect(hoveredBox.x * W, hoveredBox.y * H, hoveredBox.w * W, hoveredBox.h * H);
        ctx.restore();
      }

      const list = [...(annotations[currentPage] || [])];
      if (tempItem) list.push(tempItem);

      for (const item of list) {
        ctx.save();
        if (item.type === 'box') {
          ctx.fillStyle = item.fill;
          ctx.fillRect(item.x * W, item.y * H, item.w * W, item.h * H);
          if (item.id === selectedAnnId) {
            ctx.strokeStyle = '#4f46e5';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([4, 4]);
            ctx.strokeRect(item.x * W, item.y * H, item.w * W, item.h * H);
          }
        } else if (item.type === 'comb_text') {
          // Renders characters individually centered inside each PAN / Mobile / Aadhaar / Pincode comb box
          const cw = item.cellW * W;
          const ch = item.cellH * H;
          const pxSize = Math.max(10, Math.min(ch * 0.72, item.fontSize * scale));
          ctx.font = getCanvasFontString(item.fontFamily || 'helvetica', true, pxSize);
          ctx.fillStyle = item.color || '#1e293b';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';

          const chars = (item.text || '').toUpperCase().split('');
          for (let i = 0; i < Math.min(item.cellCount, chars.length); i++) {
            const cx = (item.x + item.cellW * (i + 0.5)) * W;
            const cy = (item.y + item.cellH * 0.53) * H;
            ctx.fillText(chars[i], cx, cy);
          }

          if (item.id === selectedAnnId) {
            ctx.strokeStyle = '#4f46e5';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([4, 4]);
            ctx.strokeRect(
              item.x * W - 2,
              item.y * H - 2,
              item.cellW * item.cellCount * W + 4,
              ch + 4
            );
          }
        } else if (item.type === 'stamp') {
          const px = item.x * W;
          const py = item.y * H;
          const bw = item.w ? item.w * W : (item.size || 20) * scale;
          const bh = item.h ? item.h * H : (item.size || 20) * scale;
          const sz = Math.min(bw, bh);

          ctx.strokeStyle = item.color || '#1e293b';
          ctx.lineWidth = Math.max(2, sz * 0.14);
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';

          if (item.kind === 'tick') {
            ctx.beginPath();
            ctx.moveTo(px + bw * 0.18, py + bh * 0.54);
            ctx.lineTo(px + bw * 0.42, py + bh * 0.8);
            ctx.lineTo(px + bw * 0.84, py + bh * 0.22);
            ctx.stroke();
          } else if (item.kind === 'cross') {
            ctx.beginPath();
            ctx.moveTo(px + bw * 0.2, py + bh * 0.2);
            ctx.lineTo(px + bw * 0.8, py + bh * 0.8);
            ctx.moveTo(px + bw * 0.8, py + bh * 0.2);
            ctx.lineTo(px + bw * 0.2, py + bh * 0.8);
            ctx.stroke();
          } else if (item.kind === 'circle') {
            ctx.beginPath();
            ctx.ellipse(
              px + bw * 0.5,
              py + bh * 0.5,
              bw * 0.44,
              bh * 0.44,
              0,
              0,
              Math.PI * 2
            );
            ctx.stroke();
          }

          if (item.id === selectedAnnId) {
            ctx.strokeStyle = '#4f46e5';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([4, 4]);
            ctx.strokeRect(px - 3, py - 3, bw + 6, bh + 6);
          }
        } else if (item.type === 'path') {
          if (item.points.length > 1) {
            ctx.globalAlpha = item.alpha ?? 1;
            ctx.strokeStyle = item.color;
            ctx.lineWidth = item.width * scale;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            ctx.moveTo(item.points[0].x * W, item.points[0].y * H);
            for (let i = 1; i < item.points.length; i++) {
              ctx.lineTo(item.points[i].x * W, item.points[i].y * H);
            }
            ctx.stroke();
          }
        } else if (item.type === 'text') {
          if (item.bgFill) {
            ctx.fillStyle = item.bgFill;
            ctx.fillRect(
              item.x * W - 2,
              item.y * H - 1,
              (item.coverW || 0.25) * W + 4,
              (item.coverH || 0.03) * H + 2
            );
          }
          const pxSize = item.fontSize * scale;
          ctx.font = getCanvasFontString(
            item.fontFamily || 'helvetica',
            item.bold,
            pxSize,
            item.italic
          );
          ctx.fillStyle = item.color;
          ctx.textBaseline = 'top';
          const lines = (item.text || '').split('\n');
          lines.forEach((line, idx) => {
            ctx.fillText(line, item.x * W, item.y * H + idx * pxSize * 1.2);
          });

          if (item.id === selectedAnnId) {
            const maxLineW = Math.max(60, ...lines.map((l) => ctx.measureText(l).width));
            const totalH = Math.max(pxSize * 1.2, lines.length * pxSize * 1.2);
            ctx.strokeStyle = '#4f46e5';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([4, 4]);
            ctx.strokeRect(item.x * W - 4, item.y * H - 4, maxLineW + 8, totalH + 8);
          }
        } else if (item.type === 'image' && item._imgEl) {
          ctx.drawImage(item._imgEl, item.x * W, item.y * H, item.w * W, item.h * H);
          if (item.id === selectedAnnId) {
            ctx.strokeStyle = '#4f46e5';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([4, 4]);
            ctx.strokeRect(item.x * W, item.y * H, item.w * W, item.h * H);
          }
        }
        ctx.restore();
      }
    },
    [annotations, currentPage, scale, selectedAnnId, hoveredBox]
  );

  useEffect(() => {
    drawOverlay();
  }, [drawOverlay, canvasDims]);

  const getNormCoords = (e) => {
    const rect = overlayCanvasRef.current.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  const findHitAnnotation = (nx, ny) => {
    const list = annotations[currentPage] || [];
    for (let i = list.length - 1; i >= 0; i--) {
      const it = list[i];
      if (it.type === 'box' || it.type === 'image') {
        if (nx >= it.x && nx <= it.x + it.w && ny >= it.y && ny <= it.y + it.h) return it;
      } else if (it.type === 'comb_text') {
        const totalW = it.cellW * it.cellCount;
        if (nx >= it.x && nx <= it.x + totalW && ny >= it.y && ny <= it.y + it.cellH) return it;
      } else if (it.type === 'stamp') {
        const w = it.w || 0.04;
        const h = it.h || 0.04;
        if (nx >= it.x - 0.01 && nx <= it.x + w + 0.01 && ny >= it.y - 0.01 && ny <= it.y + h + 0.01) return it;
      } else if (it.type === 'text') {
        if (nx >= it.x - 0.02 && nx <= it.x + 0.35 && ny >= it.y - 0.02 && ny <= it.y + 0.08) return it;
      }
    }
    return null;
  };

  const handlePointerDown = (e) => {
    if (!pdfDocProxy) return;
    const { x, y } = getNormCoords(e);

    // 1. Check if clicking an existing annotation first so dragging/editing is effortless
    const existingAnn = findHitAnnotation(x, y);
    if (existingAnn && (tool === 'select' || tool === 'smart_form')) {
      setSelectedAnnId(existingAnn.id);
      interactionRef.current = {
        mode: 'dragging',
        startX: x,
        startY: y,
        currentItem: existingAnn,
        dragOffsetX: x - existingAnn.x,
        dragOffsetY: y - existingAnn.y,
      };
      return;
    }

    // 2. SEJDA SMART FORM & EXISTING TEXT RECOGNITION
    if (tool === 'smart_form') {
      // Check if clicking an existing PDF text span -> auto-fetch its font, size, and color!
      const hitSpan = extractedTextItems.find(
        (sp) => x >= sp.x && x <= sp.x + sp.w && y >= sp.y && y <= sp.y + sp.h
      );
      const region = analyzePdfRegionAtPoint(pdfCanvasRef.current, x, y);

      if (hitSpan) {
        setFontFamily(hitSpan.fontFamily);
        setFontSize(hitSpan.fontSizePt);
        setIsBold(hitSpan.isBold);
        setIsItalic(hitSpan.isItalic);
        if (region?.ink) setToolColor(region.ink);

        const id = `ann_${Date.now()}`;
        const editExisting = {
          id,
          type: 'text',
          x: hitSpan.x,
          y: hitSpan.y,
          text: hitSpan.str,
          fontSize: hitSpan.fontSizePt,
          fontFamily: hitSpan.fontFamily,
          color: region?.ink || toolColor,
          bold: hitSpan.isBold,
          italic: hitSpan.isItalic,
          bgFill: region?.bg || '#ffffff',
          coverW: hitSpan.w,
          coverH: hitSpan.h,
        };
        setAnnotations((prev) => ({
          ...prev,
          [currentPage]: [...(prev[currentPage] || []), editExisting],
        }));
        setSelectedAnnId(id);
        notify(`Matched document font (${hitSpan.fontFamily.toUpperCase()} ${hitSpan.fontSizePt}pt)!`, 'info');
        return;
      }

      // Check if clicking inside a PAN / Mobile / Aadhaar / Pincode comb grid
      if (region?.kind === 'comb') {
        const id = `ann_${Date.now()}`;
        const combItem = {
          id,
          type: 'comb_text',
          x: region.x,
          y: region.y,
          cellW: region.cellW,
          cellH: region.cellH,
          cellCount: region.cellCount,
          text: 'ABCDE1234F'.slice(0, region.cellCount),
          fontSize: Math.max(11, Math.round(region.cellH * canvasDims.height * 0.68)),
          fontFamily: 'helvetica',
          color: region.ink || toolColor,
        };
        setAnnotations((prev) => ({
          ...prev,
          [currentPage]: [...(prev[currentPage] || []), combItem],
        }));
        setSelectedAnnId(id);
        notify(`Auto-detected ${region.cellCount}-box comb grid (PAN/Mobile/ID)!`, 'success');
        return;
      }

      // Check if clicking inside an empty checkbox -> auto-place centered tick inside the box!
      if (region?.kind === 'checkbox_box') {
        const id = `ann_${Date.now()}`;
        const tickItem = {
          id,
          type: 'stamp',
          kind: 'tick',
          x: region.x,
          y: region.y,
          w: region.w,
          h: region.h,
          color: region.ink || toolColor,
        };
        setAnnotations((prev) => ({
          ...prev,
          [currentPage]: [...(prev[currentPage] || []), tickItem],
        }));
        setSelectedAnnId(id);
        notify('Auto-detected form checkbox & snapped tick mark inside!', 'success');
        return;
      }

      // Otherwise place clean text directly where clicked using sampled ink color
      if (region?.ink) setToolColor(region.ink);
      const id = `ann_${Date.now()}`;
      const newText = {
        id,
        type: 'text',
        x,
        y: region?.kind === 'underline' ? Math.max(0, region.y - 0.022) : y,
        text: 'Type here',
        fontSize,
        fontFamily,
        color: region?.ink || toolColor,
        bold: isBold,
        italic: isItalic,
      };
      setAnnotations((prev) => ({
        ...prev,
        [currentPage]: [...(prev[currentPage] || []), newText],
      }));
      setSelectedAnnId(id);
      return;
    }

    if (tool === 'select') {
      setSelectedAnnId(null);
      return;
    }

    if (tool === 'text') {
      const region = analyzePdfRegionAtPoint(pdfCanvasRef.current, x, y);
      const id = `ann_${Date.now()}`;
      const newText = {
        id,
        type: 'text',
        x,
        y,
        text: 'Type text here',
        fontSize,
        fontFamily,
        color: region?.ink || toolColor,
        bold: isBold,
        italic: isItalic,
      };
      setAnnotations((prev) => ({
        ...prev,
        [currentPage]: [...(prev[currentPage] || []), newText],
      }));
      setSelectedAnnId(id);
      setTool('smart_form');
      return;
    }

    // Tick / Cross / Circle auto-snap inside any detected box at click point
    if (['tick', 'cross', 'circle'].includes(tool)) {
      const region = analyzePdfRegionAtPoint(pdfCanvasRef.current, x, y);
      const id = `ann_${Date.now()}`;
      const snappedBox = region?.kind === 'checkbox_box';
      const newStamp = {
        id,
        type: 'stamp',
        kind: tool,
        x: snappedBox ? region.x : x - 0.012,
        y: snappedBox ? region.y : y - 0.012,
        w: snappedBox ? region.w : undefined,
        h: snappedBox ? region.h : undefined,
        size: Math.max(16, fontSize + 4),
        color: toolColor,
      };
      setAnnotations((prev) => ({
        ...prev,
        [currentPage]: [...(prev[currentPage] || []), newStamp],
      }));
      setSelectedAnnId(id);
      return;
    }

    if (tool === 'whiteout' || tool === 'redact') {
      interactionRef.current = {
        mode: 'box',
        startX: x,
        startY: y,
        currentItem: {
          id: `ann_${Date.now()}`,
          type: 'box',
          x,
          y,
          w: 0,
          h: 0,
          fill: tool === 'whiteout' ? '#ffffff' : '#000000',
        },
      };
      return;
    }

    if (tool === 'pen' || tool === 'highlight') {
      interactionRef.current = {
        mode: 'drawing',
        startX: x,
        startY: y,
        currentItem: {
          id: `ann_${Date.now()}`,
          type: 'path',
          points: [{ x, y }],
          color: tool === 'highlight' ? '#facc15' : toolColor,
          width: tool === 'highlight' ? 16 : strokeWidth,
          alpha: tool === 'highlight' ? 0.38 : 1,
        },
      };
    }
  };

  const handlePointerMove = (e) => {
    const state = interactionRef.current;
    const { x, y } = getNormCoords(e);

    if (!state.mode && pdfDocProxy && (tool === 'smart_form' || ['tick', 'cross', 'circle'].includes(tool))) {
      const hitSpan = tool === 'smart_form'
        ? extractedTextItems.find((sp) => x >= sp.x && x <= sp.x + sp.w && y >= sp.y && y <= sp.y + sp.h)
        : null;
      if (hitSpan) {
        setHoveredBox({ kind: 'text_span', x: hitSpan.x, y: hitSpan.y, w: hitSpan.w, h: hitSpan.h });
      } else {
        const reg = analyzePdfRegionAtPoint(pdfCanvasRef.current, x, y);
        if (reg?.kind === 'checkbox_box') {
          setHoveredBox({ kind: 'box', x: reg.x, y: reg.y, w: reg.w, h: reg.h });
        } else if (reg?.kind === 'comb') {
          setHoveredBox({
            kind: 'comb',
            x: reg.x,
            y: reg.y,
            w: reg.cellW * reg.cellCount,
            h: reg.cellH,
          });
        } else {
          setHoveredBox(null);
        }
      }
    }

    if (!state.mode) return;

    if (state.mode === 'dragging' && state.currentItem) {
      const newX = Math.max(0, Math.min(0.95, x - state.dragOffsetX));
      const newY = Math.max(0, Math.min(0.95, y - state.dragOffsetY));
      setAnnotations((prev) => ({
        ...prev,
        [currentPage]: (prev[currentPage] || []).map((it) =>
          it.id === state.currentItem.id ? { ...it, x: newX, y: newY } : it
        ),
      }));
    } else if (state.mode === 'box' && state.currentItem) {
      const box = {
        ...state.currentItem,
        x: Math.min(state.startX, x),
        y: Math.min(state.startY, y),
        w: Math.abs(x - state.startX),
        h: Math.abs(y - state.startY),
      };
      state.currentItem = box;
      drawOverlay(box);
    } else if (state.mode === 'drawing' && state.currentItem) {
      state.currentItem.points.push({ x, y });
      drawOverlay(state.currentItem);
    }
  };

  const handlePointerUp = () => {
    const state = interactionRef.current;
    if (!state.mode) return;

    if ((state.mode === 'box' || state.mode === 'drawing') && state.currentItem) {
      const item = state.currentItem;
      const valid =
        item.type === 'box' ? item.w > 0.005 && item.h > 0.005 : item.points.length > 1;
      if (valid) {
        setAnnotations((prev) => ({
          ...prev,
          [currentPage]: [...(prev[currentPage] || []), item],
        }));
        setSelectedAnnId(item.id);
      }
    }
    interactionRef.current = { mode: null, currentItem: null };
  };

  const selectedAnnotation = useMemo(() => {
    return (annotations[currentPage] || []).find((it) => it.id === selectedAnnId) || null;
  }, [annotations, currentPage, selectedAnnId]);

  const updateSelectedAnnotation = (patch) => {
    if (!selectedAnnId) return;
    setAnnotations((prev) => ({
      ...prev,
      [currentPage]: (prev[currentPage] || []).map((it) =>
        it.id === selectedAnnId ? { ...it, ...patch } : it
      ),
    }));
  };

  const deleteSelectedAnnotation = () => {
    if (!selectedAnnId) return;
    setAnnotations((prev) => ({
      ...prev,
      [currentPage]: (prev[currentPage] || []).filter((it) => it.id !== selectedAnnId),
    }));
    setSelectedAnnId(null);
  };

  const undoLastAnnotation = () => {
    setAnnotations((prev) => {
      const list = prev[currentPage] || [];
      if (!list.length) return prev;
      return {
        ...prev,
        [currentPage]: list.slice(0, -1),
      };
    });
    setSelectedAnnId(null);
  };

  const addImageOverlayToPage = async (dataUrl, defaultWidthNorm = 0.25) => {
    const imgEl = await loadImage(dataUrl);
    const aspect = imgEl.height / imgEl.width;
    const pageAspect = canvasDims.height / canvasDims.width;
    const w = defaultWidthNorm;
    const h = (w * aspect) / pageAspect;
    const id = `ann_${Date.now()}`;
    const item = {
      id,
      type: 'image',
      x: 0.35,
      y: 0.4,
      w,
      h,
      dataUrl,
      _imgEl: imgEl,
    };
    setAnnotations((prev) => ({
      ...prev,
      [currentPage]: [...(prev[currentPage] || []), item],
    }));
    setSelectedAnnId(id);
    setTool('smart_form');
    notify('Placed on page! Drag to move or resize.', 'success');
  };

  const handleInsertImageFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      await addImageOverlayToPage(reader.result, 0.28);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const startSigStroke = (e) => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    const ctx = canvas.getContext('2d');
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(clientX - rect.left, clientY - rect.top);
    setIsDrawingSig(true);
  };

  const moveSigStroke = (e) => {
    if (!isDrawingSig || !sigCanvasRef.current) return;
    const canvas = sigCanvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    const ctx = canvas.getContext('2d');
    ctx.lineTo(clientX - rect.left, clientY - rect.top);
    ctx.stroke();
  };

  const endSigStroke = () => setIsDrawingSig(false);

  const clearSigPad = () => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
  };

  useEffect(() => {
    let active = true;
    async function refreshCleanedSig() {
      if (!uploadedSigRaw) {
        setUploadedSigClean(null);
        return;
      }
      const cleaned = await cleanSignatureImage(uploadedSigRaw, sigCleanThreshold, 40, true);
      if (active) setUploadedSigClean(cleaned);
    }
    refreshCleanedSig();
    return () => {
      active = false;
    };
  }, [uploadedSigRaw, sigCleanThreshold]);

  const insertSignatureFromModal = async () => {
    if (sigModalTab === 'draw') {
      const canvas = sigCanvasRef.current;
      if (!canvas) return;
      const dataUrl = canvas.toDataURL('image/png');
      setShowSigModal(false);
      await addImageOverlayToPage(dataUrl, 0.24);
    } else if (uploadedSigClean) {
      setShowSigModal(false);
      await addImageOverlayToPage(uploadedSigClean, 0.24);
    }
  };

  const buildEditedPdfBlob = async () => {
    const pdfDoc = await PDFDocument.load(pdfBytes);
    const pages = pdfDoc.getPages();

    for (let pIdx = 0; pIdx < pages.length; pIdx++) {
      setGlobalLoader({
        active: true,
        percent: Math.round(((pIdx + 0.5) / pages.length) * 95),
        label: `Saving edits to page ${pIdx + 1} of ${pages.length}...`,
      });
      const pageNum = pIdx + 1;
      const pageAnns = annotations[pageNum] || [];
      if (!pageAnns.length) continue;

      const page = pages[pIdx];
      const { width: pW, height: pH } = page.getSize();

      for (const item of pageAnns) {
        if (item.type === 'box') {
          const isWhite = item.fill === '#ffffff';
          page.drawRectangle({
            x: item.x * pW,
            y: pH - (item.y + item.h) * pH,
            width: item.w * pW,
            height: item.h * pH,
            color: isWhite ? rgb(1, 1, 1) : rgb(0, 0, 0),
          });
        } else if (item.type === 'comb_text') {
          const fontRef = await pdfDoc.embedFont(
            getStandardFontKey(item.fontFamily || 'helvetica', true, false)
          );
          const { r, g, b } = hexToRgbNorm(item.color || '#1e293b');
          const chars = (item.text || '').toUpperCase().split('');
          const sz = Math.max(9, Math.min(item.cellH * pH * 0.72, item.fontSize));
          for (let i = 0; i < Math.min(item.cellCount, chars.length); i++) {
            const ch = chars[i];
            const charW = fontRef.widthOfTextAtSize(ch, sz);
            const cx = (item.x + item.cellW * (i + 0.5)) * pW - charW / 2;
            const cy = pH - (item.y + item.cellH * 0.72) * pH;
            page.drawText(ch, {
              x: cx,
              y: cy,
              size: sz,
              font: fontRef,
              color: rgb(r, g, b),
            });
          }
        } else if (item.type === 'stamp') {
          const { r, g, b } = hexToRgbNorm(item.color || '#1e293b');
          const c = rgb(r, g, b);
          const bw = item.w ? item.w * pW : item.size || 20;
          const bh = item.h ? item.h * pH : item.size || 20;
          const x0 = item.x * pW;
          const yTop = pH - item.y * pH;

          if (item.kind === 'tick') {
            page.drawLine({
              start: { x: x0 + bw * 0.18, y: yTop - bh * 0.54 },
              end: { x: x0 + bw * 0.42, y: yTop - bh * 0.8 },
              thickness: 2.1,
              color: c,
            });
            page.drawLine({
              start: { x: x0 + bw * 0.42, y: yTop - bh * 0.8 },
              end: { x: x0 + bw * 0.84, y: yTop - bh * 0.22 },
              thickness: 2.1,
              color: c,
            });
          } else if (item.kind === 'cross') {
            page.drawLine({
              start: { x: x0 + bw * 0.2, y: yTop - bh * 0.2 },
              end: { x: x0 + bw * 0.8, y: yTop - bh * 0.8 },
              thickness: 2.1,
              color: c,
            });
            page.drawLine({
              start: { x: x0 + bw * 0.8, y: yTop - bh * 0.2 },
              end: { x: x0 + bw * 0.2, y: yTop - bh * 0.8 },
              thickness: 2.1,
              color: c,
            });
          } else if (item.kind === 'circle') {
            page.drawEllipse({
              x: x0 + bw * 0.5,
              y: yTop - bh * 0.5,
              xScale: bw * 0.44,
              yScale: bh * 0.44,
              borderColor: c,
              borderWidth: 1.8,
            });
          }
        } else if (item.type === 'text') {
          if (item.bgFill) {
            const bgRgb = hexToRgbNorm(item.bgFill);
            page.drawRectangle({
              x: item.x * pW - 2,
              y: pH - (item.y + (item.coverH || 0.03)) * pH - 1,
              width: (item.coverW || 0.25) * pW + 4,
              height: (item.coverH || 0.03) * pH + 2,
              color: rgb(bgRgb.r, bgRgb.g, bgRgb.b),
            });
          }
          const fontRef = await pdfDoc.embedFont(
            getStandardFontKey(item.fontFamily || 'helvetica', item.bold, item.italic)
          );
          const { r, g, b } = hexToRgbNorm(item.color);
          const lines = (item.text || '').split('\n');
          lines.forEach((line, lIdx) => {
            page.drawText(line, {
              x: item.x * pW,
              y: pH - item.y * pH - item.fontSize * (lIdx + 0.85),
              size: item.fontSize,
              font: fontRef,
              color: rgb(r, g, b),
            });
          });
        } else if (item.type === 'image') {
          const imgBytes = dataURLToUint8Array(item.dataUrl);
          const isPng = item.dataUrl.startsWith('data:image/png');
          const embedded = isPng
            ? await pdfDoc.embedPng(imgBytes)
            : await pdfDoc.embedJpg(imgBytes);
          page.drawImage(embedded, {
            x: item.x * pW,
            y: pH - (item.y + item.h) * pH,
            width: item.w * pW,
            height: item.h * pH,
          });
        } else if (item.type === 'path' && item.points.length > 1) {
          const strokeCanvas = document.createElement('canvas');
          strokeCanvas.width = Math.round(pW * 2);
          strokeCanvas.height = Math.round(pH * 2);
          const sCtx = strokeCanvas.getContext('2d');
          sCtx.globalAlpha = item.alpha ?? 1;
          sCtx.strokeStyle = item.color;
          sCtx.lineWidth = item.width * 2;
          sCtx.lineCap = 'round';
          sCtx.lineJoin = 'round';
          sCtx.beginPath();
          sCtx.moveTo(
            item.points[0].x * strokeCanvas.width,
            item.points[0].y * strokeCanvas.height
          );
          for (let k = 1; k < item.points.length; k++) {
            sCtx.lineTo(
              item.points[k].x * strokeCanvas.width,
              item.points[k].y * strokeCanvas.height
            );
          }
          sCtx.stroke();
          const pngBytes = dataURLToUint8Array(strokeCanvas.toDataURL('image/png'));
          const pngImg = await pdfDoc.embedPng(pngBytes);
          page.drawImage(pngImg, { x: 0, y: 0, width: pW, height: pH });
        }
      }
    }

    const outBytes = await pdfDoc.save();
    return new Blob([outBytes], { type: 'application/pdf' });
  };

  const handleExportAction = async (mode) => {
    if (!pdfBytes) return;
    setIsExporting(true);
    setGlobalLoader({ active: true, percent: 15, label: 'Exporting edited PDF...' });
    try {
      const blob = await buildEditedPdfBlob();
      const cleanName = `${(fileName.trim() || 'Edited_Document').replace(/\.pdf$/i, '')}.pdf`;

      if (mode === 'zip') {
        onAddToBatch(blob, cleanName);
      } else if (mode === 'preview') {
        openPreview({
          kind: 'pdf',
          url: URL.createObjectURL(blob),
          blob,
          filename: cleanName,
          subtitle: `Edited PDF • ${formatBytes(blob.size)}`,
        });
      } else {
        downloadBlob(blob, cleanName);
        notify(`Downloaded "${cleanName}" with all edits applied!`, 'success');
      }
    } catch (err) {
      console.error(err);
      notify('Failed to save edited PDF.', 'error');
    } finally {
      setIsExporting(false);
      setGlobalLoader({ active: false, percent: 100, label: '' });
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <FilePenLine className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            Sejda-Style Smart PDF Editor (Auto-Form, Comb Boxes & Font Matching)
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Automatically detects checkboxes, PAN/Mobile/Aadhaar comb boxes, and existing text fonts/colors—renders at full high-DPI sharpness.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-sm font-semibold transition cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            {pdfDocProxy ? 'Open Another PDF' : 'Upload PDF'}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf"
            onChange={handlePdfUpload}
            className="hidden"
          />

          {pdfDocProxy && (
            <>
              <div className="flex items-center bg-slate-100 dark:bg-slate-800 rounded-xl px-3 py-2 border border-slate-300 dark:border-slate-700">
                <input
                  type="text"
                  value={fileName}
                  onChange={(e) => setFileName(e.target.value)}
                  className="bg-transparent text-sm font-medium focus:outline-none w-32 sm:w-40"
                />
                <span className="text-xs font-semibold text-slate-500">.pdf</span>
              </div>
              <button
                onClick={() => handleExportAction('preview')}
                disabled={isExporting}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-bold transition cursor-pointer"
              >
                <Eye className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                Preview
              </button>
              <button
                onClick={() => handleExportAction('download')}
                disabled={isExporting}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm transition cursor-pointer"
              >
                <Download className="w-4 h-4" />
                {isExporting ? 'Saving...' : 'Download PDF'}
              </button>
              <button
                onClick={() => handleExportAction('zip')}
                disabled={isExporting}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-bold transition cursor-pointer"
              >
                <PackagePlus className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                + ZIP
              </button>
            </>
          )}
        </div>
      </div>

      {!pdfDocProxy ? (
        <div
          onClick={() => fileInputRef.current?.click()}
          className="cursor-pointer bg-white dark:bg-slate-900 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-indigo-500 p-14 text-center flex flex-col items-center justify-center min-h-[380px] transition shadow-sm"
        >
          <div className="w-16 h-16 rounded-2xl bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mb-4">
            <FilePenLine className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-bold mb-1">Select a PDF File to Edit (Sejda Mode)</h3>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md">
            Click any existing text to edit in its matched font, click checkboxes to snap ticks, or click PAN/Mobile boxes to auto-fill characters per cell.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-3 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'smart_form', Icon: Wand2, label: 'Smart Form / Edit Text' },
                { id: 'select', Icon: MousePointer2, label: 'Move' },
                { id: 'text', Icon: Type, label: 'Text' },
                { id: 'tick', Icon: Check, label: 'Snap Tick' },
                { id: 'cross', Icon: X, label: 'Snap Cross' },
                { id: 'circle', Icon: Circle, label: 'Snap Circle' },
                { id: 'whiteout', Icon: Eraser, label: 'Whiteout' },
                { id: 'redact', Icon: Square, label: 'Redact' },
                { id: 'pen', Icon: PenTool, label: 'Pen' },
                { id: 'highlight', Icon: Highlighter, label: 'Highlight' },
              ].map(({ id, Icon, label }) => (
                <button
                  key={id}
                  onClick={() => setTool(id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                    tool === id
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              ))}

              <button
                onClick={() => setShowSigModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 transition cursor-pointer"
              >
                <Signature className="w-3.5 h-3.5" />
                Sign
              </button>

              <button
                onClick={() => imageInsertInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 transition cursor-pointer"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                Image
              </button>
              <input
                ref={imageInsertInputRef}
                type="file"
                accept="image/*"
                onChange={handleInsertImageFile}
                className="hidden"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={fontFamily}
                onChange={(e) => {
                  const fam = e.target.value;
                  setFontFamily(fam);
                  if (selectedAnnotation?.type === 'text' || selectedAnnotation?.type === 'comb_text') {
                    updateSelectedAnnotation({ fontFamily: fam });
                  }
                }}
                title="Document Font Family"
                className="bg-slate-100 dark:bg-slate-800 text-xs font-semibold rounded-lg px-2.5 py-2 border border-slate-200 dark:border-slate-700"
              >
                {PDF_FONT_CATALOG.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>

              <input
                type="color"
                value={toolColor}
                onChange={(e) => {
                  setToolColor(e.target.value);
                  if (
                    selectedAnnotation?.type === 'text' ||
                    selectedAnnotation?.type === 'stamp' ||
                    selectedAnnotation?.type === 'comb_text'
                  ) {
                    updateSelectedAnnotation({ color: e.target.value });
                  }
                }}
                title="Ink Color"
                className="w-8 h-8 rounded-lg cursor-pointer border border-slate-300 dark:border-slate-700 bg-transparent"
              />

              <select
                value={fontSize}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setFontSize(val);
                  if (selectedAnnotation?.type === 'text' || selectedAnnotation?.type === 'comb_text') {
                    updateSelectedAnnotation({ fontSize: val });
                  } else if (selectedAnnotation?.type === 'stamp') {
                    updateSelectedAnnotation({ size: val + 4 });
                  }
                }}
                className="bg-slate-100 dark:bg-slate-800 text-xs font-semibold rounded-lg px-2 py-2 border border-slate-200 dark:border-slate-700"
              >
                {[8, 9, 10, 11, 12, 14, 16, 18, 22, 28, 36].map((sz) => (
                  <option key={sz} value={sz}>
                    {sz} pt
                  </option>
                ))}
              </select>

              <button
                onClick={() => {
                  setIsBold(!isBold);
                  if (selectedAnnotation?.type === 'text') {
                    updateSelectedAnnotation({ bold: !isBold });
                  }
                }}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                  isBold
                    ? 'bg-slate-800 text-white border-slate-800'
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                }`}
              >
                B
              </button>

              <button
                onClick={() => {
                  setIsItalic(!isItalic);
                  if (selectedAnnotation?.type === 'text') {
                    updateSelectedAnnotation({ italic: !isItalic });
                  }
                }}
                className={`px-2.5 py-1.5 rounded-lg text-xs italic font-bold border cursor-pointer ${
                  isItalic
                    ? 'bg-slate-800 text-white border-slate-800'
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                }`}
              >
                I
              </button>

              {tool === 'pen' && (
                <select
                  value={strokeWidth}
                  onChange={(e) => setStrokeWidth(Number(e.target.value))}
                  className="bg-slate-100 dark:bg-slate-800 text-xs font-semibold rounded-lg px-2 py-2 border border-slate-200 dark:border-slate-700"
                >
                  {[2, 3, 5, 8].map((w) => (
                    <option key={w} value={w}>
                      {w}pt
                    </option>
                  ))}
                </select>
              )}

              <button
                onClick={undoLastAnnotation}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
                Undo
              </button>
            </div>
          </div>

          {selectedAnnotation && (
            <div className="bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
              {selectedAnnotation.type === 'text' ? (
                <div className="flex-1 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300">
                    Edit Text ({selectedAnnotation.fontFamily}):
                  </span>
                  <input
                    type="text"
                    value={selectedAnnotation.text}
                    onChange={(e) => updateSelectedAnnotation({ text: e.target.value })}
                    className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 text-sm focus:outline-none"
                  />
                </div>
              ) : selectedAnnotation.type === 'comb_text' ? (
                <div className="flex-1 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1">
                    <Grid className="w-3.5 h-3.5" />
                    Comb Boxes ({selectedAnnotation.cellCount} cells):
                  </span>
                  <input
                    type="text"
                    maxLength={selectedAnnotation.cellCount}
                    value={selectedAnnotation.text}
                    onChange={(e) => updateSelectedAnnotation({ text: e.target.value })}
                    placeholder="Enter PAN / Mobile / ID"
                    className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 text-sm font-mono uppercase tracking-widest focus:outline-none"
                  />
                </div>
              ) : selectedAnnotation.type === 'image' ? (
                <div className="flex items-center gap-3">
                  <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300">
                    Resize:
                  </span>
                  <input
                    type="range"
                    min="0.08"
                    max="0.75"
                    step="0.02"
                    value={selectedAnnotation.w}
                    onChange={(e) => {
                      const ratio = Number(e.target.value) / selectedAnnotation.w;
                      updateSelectedAnnotation({
                        w: Number(e.target.value),
                        h: selectedAnnotation.h * ratio,
                      });
                    }}
                    className="w-36 accent-indigo-600"
                  />
                </div>
              ) : (
                <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                  Selected — drag to fine-tune position or delete
                </span>
              )}

              <button
                onClick={deleteSelectedAnnotation}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 px-2">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1}
                className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-sm font-semibold">
                Page {currentPage} of {numPages}
              </span>
              <button
                onClick={() => setCurrentPage((p) => Math.min(numPages, p + 1))}
                disabled={currentPage >= numPages}
                className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setScale((s) => Math.max(0.6, +(s - 0.15).toFixed(2)))}
                className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="text-xs font-bold w-12 text-center">
                {Math.round(scale * 100)}%
              </span>
              <button
                onClick={() => setScale((s) => Math.min(2.4, +(s + 0.15).toFixed(2)))}
                className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="bg-slate-200/80 dark:bg-slate-950 rounded-2xl p-4 sm:p-6 overflow-auto flex justify-center border border-slate-300 dark:border-slate-800 min-h-[540px]">
            <div
              className="relative shadow-2xl bg-white"
              style={{ width: canvasDims.width, height: canvasDims.height }}
            >
              <canvas ref={pdfCanvasRef} className="block" />
              <canvas
                ref={overlayCanvasRef}
                width={canvasDims.width}
                height={canvasDims.height}
                onMouseDown={handlePointerDown}
                onMouseMove={handlePointerMove}
                onMouseUp={handlePointerUp}
                onMouseLeave={() => setHoveredBox(null)}
                onTouchStart={handlePointerDown}
                onTouchMove={handlePointerMove}
                onTouchEnd={handlePointerUp}
                className={`absolute inset-0 touch-none ${
                  tool === 'select' ? 'cursor-move' : 'cursor-crosshair'
                }`}
              />
            </div>
          </div>
        </div>
      )}

      {showSigModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base flex items-center gap-2">
                <Signature className="w-5 h-5 text-emerald-600" />
                Add Signature to PDF
              </h3>
              <button
                onClick={() => setShowSigModal(false)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
              <button
                onClick={() => setSigModalTab('draw')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  sigModalTab === 'draw'
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                Draw Signature
              </button>
              <button
                onClick={() => setSigModalTab('upload')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  sigModalTab === 'upload'
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                Upload & Clean Photo
              </button>
            </div>

            {sigModalTab === 'draw' ? (
              <>
                <div className="border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl bg-white overflow-hidden">
                  <canvas
                    ref={sigCanvasRef}
                    width={400}
                    height={160}
                    onMouseDown={startSigStroke}
                    onMouseMove={moveSigStroke}
                    onMouseUp={endSigStroke}
                    onMouseLeave={endSigStroke}
                    onTouchStart={startSigStroke}
                    onTouchMove={moveSigStroke}
                    onTouchEnd={endSigStroke}
                    className="w-full h-40 touch-none cursor-crosshair block"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <button
                    onClick={clearSigPad}
                    className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold hover:bg-slate-200 cursor-pointer"
                  >
                    Clear Pad
                  </button>
                  <button
                    onClick={insertSignatureFromModal}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                  >
                    Insert Signature
                  </button>
                </div>
              </>
            ) : (
              <div className="space-y-3">
                <button
                  onClick={() => sigUploadInputRef.current?.click()}
                  className="w-full py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Upload className="w-4 h-4 text-indigo-600" />
                  {uploadedSigRaw ? 'Choose Another Signature Photo' : 'Select Signature Photo'}
                </button>
                <input
                  ref={sigUploadInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => setUploadedSigRaw(reader.result);
                    reader.readAsDataURL(file);
                    e.target.value = '';
                  }}
                  className="hidden"
                />

                {uploadedSigClean && (
                  <>
                    <div className="bg-slate-100 dark:bg-slate-950 rounded-xl p-4 flex items-center justify-center h-36 border border-slate-200 dark:border-slate-800">
                      <img
                        src={uploadedSigClean}
                        alt="Cleaned Signature"
                        className="max-h-28 object-contain"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-xs font-medium mb-1">
                        <span>Background Cleanup Threshold</span>
                        <span>{sigCleanThreshold}</span>
                      </div>
                      <input
                        type="range"
                        min="90"
                        max="235"
                        value={sigCleanThreshold}
                        onChange={(e) => setSigCleanThreshold(Number(e.target.value))}
                        className="w-full accent-indigo-600"
                      />
                    </div>
                    <button
                      onClick={insertSignatureFromModal}
                      className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                    >
                      Place Transparent Signature
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// MODULE 3: MERGE, SPLIT & ORGANIZE PDFs (VERTICAL LIST + UNIFORM A4)
// ============================================================================

const MergeSplitModule = ({ notify, onAddToBatch, openPreview, setGlobalLoader }) => {
  const [pageItems, setPageItems] = useState([]);
  const [outputName, setOutputName] = useState('Merged_A4_Document');
  const [forceA4, setForceA4] = useState(true);
  const [isBuilding, setIsBuilding] = useState(false);
  const [dragIndex, setDragIndex] = useState(null);
  const fileInputRef = useRef(null);
  const imageAddInputRef = useRef(null);

  const handleFilesAdded = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setGlobalLoader({ active: true, percent: 10, label: 'Reading PDF pages at high quality...' });
    try {
      const newItems = [];
      for (let fIdx = 0; fIdx < files.length; fIdx++) {
        const file = files[fIdx];
        if (file.type !== 'application/pdf') continue;
        const buffer = await file.arrayBuffer();
        const sourceBytes = new Uint8Array(buffer);
        const pdf = await pdfjsLib.getDocument({ data: sourceBytes.slice() }).promise;

        for (let i = 1; i <= pdf.numPages; i++) {
          const pct = Math.round(((fIdx + i / pdf.numPages) / files.length) * 95);
          setGlobalLoader({
            active: true,
            percent: pct,
            label: `Rendering ${file.name} (Page ${i}/${pdf.numPages})...`,
          });
          const page = await pdf.getPage(i);
          const viewport = page.getViewport({ scale: 0.75 });
          const canvas = document.createElement('canvas');
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          const ctx = canvas.getContext('2d');
          await page.render({ canvasContext: ctx, viewport }).promise;

          newItems.push({
            id: `mp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            kind: 'pdf_page',
            sourceName: file.name,
            sourceBytes,
            pageIndex: i - 1,
            thumbUrl: canvas.toDataURL('image/jpeg', 0.92),
            rotation: 0,
            selected: true,
          });
        }
      }
      setPageItems((prev) => [...prev, ...newItems]);
      notify(`Added ${newItems.length} PDF page(s) in vertical list.`, 'success');
    } catch (err) {
      console.error(err);
      notify('Error reading one or more PDF files.', 'error');
    } finally {
      setGlobalLoader({ active: false, percent: 100, label: '' });
      e.target.value = '';
    }
  };

  const handleImagesAddedToSequence = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setGlobalLoader({ active: true, percent: 25, label: 'Loading images...' });
    try {
      const added = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        if (!file.type.startsWith('image/')) continue;
        setGlobalLoader({
          active: true,
          percent: Math.round(((i + 0.5) / files.length) * 95),
          label: `Adding image ${i + 1} of ${files.length}...`,
        });
        const dataUrl = await new Promise((res) => {
          const reader = new FileReader();
          reader.onload = () => res(reader.result);
          reader.readAsDataURL(file);
        });
        added.push({
          id: `imgp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          kind: 'image_page',
          sourceName: file.name,
          imgDataUrl: dataUrl,
          thumbUrl: dataUrl,
          rotation: 0,
          selected: true,
        });
      }
      setPageItems((prev) => [...prev, ...added]);
      notify(`Inserted ${added.length} image page(s) vertically!`, 'success');
    } finally {
      setGlobalLoader({ active: false, percent: 100, label: '' });
      e.target.value = '';
    }
  };

  const toggleSelect = (id) => {
    setPageItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, selected: !item.selected } : item))
    );
  };

  const selectAll = (val) => {
    setPageItems((prev) => prev.map((item) => ({ ...item, selected: val })));
  };

  const rotateItem = (id) => {
    setPageItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, rotation: (item.rotation + 90) % 360 } : item
      )
    );
  };

  const moveItem = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= pageItems.length) return;
    const copy = [...pageItems];
    const [moved] = copy.splice(idx, 1);
    copy.splice(target, 0, moved);
    setPageItems(copy);
  };

  const handleDropReorder = (fromIdx, toIdx) => {
    if (fromIdx === null || fromIdx === toIdx || toIdx < 0 || toIdx >= pageItems.length) return;
    const copy = [...pageItems];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    setPageItems(copy);
  };

  const removeItem = (id) => {
    setPageItems((prev) => prev.filter((item) => item.id !== id));
  };

  const buildPdfFromItems = async (onlySelected = true) => {
    const list = onlySelected ? pageItems.filter((p) => p.selected) : pageItems;
    if (!list.length) {
      notify('Select at least one page to export.', 'error');
      return null;
    }
    setIsBuilding(true);
    setGlobalLoader({ active: true, percent: 10, label: 'Merging pages into uniform A4 PDF...' });
    try {
      const outDoc = await PDFDocument.create();
      const loadedDocsCache = new Map();

      for (let i = 0; i < list.length; i++) {
        setGlobalLoader({
          active: true,
          percent: Math.round(((i + 0.5) / list.length) * 95),
          label: `Merging page ${i + 1} of ${list.length}...`,
        });
        const item = list[i];
        if (item.kind === 'image_page') {
          if (forceA4) {
            await appendImageAsA4Page(outDoc, item.imgDataUrl, 24);
          } else {
            const isPng = item.imgDataUrl.startsWith('data:image/png');
            const img = isPng
              ? await outDoc.embedPng(dataURLToUint8Array(item.imgDataUrl))
              : await outDoc.embedJpg(dataURLToUint8Array(item.imgDataUrl));
            const pg = outDoc.addPage([img.width, img.height]);
            pg.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
            if (item.rotation) pg.setRotation(degrees(item.rotation % 360));
          }
          continue;
        }

        let srcDoc = loadedDocsCache.get(item.sourceBytes);
        if (!srcDoc) {
          srcDoc = await PDFDocument.load(item.sourceBytes);
          loadedDocsCache.set(item.sourceBytes, srcDoc);
        }

        if (forceA4) {
          await appendNormalizedA4Page(outDoc, srcDoc, item.pageIndex, item.rotation, 24);
        } else {
          const [copiedPage] = await outDoc.copyPages(srcDoc, [item.pageIndex]);
          if (item.rotation) {
            const existingAngle = copiedPage.getRotation().angle || 0;
            copiedPage.setRotation(degrees((existingAngle + item.rotation) % 360));
          }
          outDoc.addPage(copiedPage);
        }
      }

      const pdfBytes = await outDoc.save();
      return {
        blob: new Blob([pdfBytes], { type: 'application/pdf' }),
        count: list.length,
      };
    } catch (err) {
      console.error(err);
      notify('Failed to merge/split PDF pages.', 'error');
      return null;
    } finally {
      setIsBuilding(false);
      setGlobalLoader({ active: false, percent: 100, label: '' });
    }
  };

  const handleExport = async (mode) => {
    const built = await buildPdfFromItems(true);
    if (!built) return;
    const cleanName = `${(outputName.trim() || 'Merged_A4_Document').replace(/\.pdf$/i, '')}.pdf`;
    if (mode === 'zip') {
      onAddToBatch(built.blob, cleanName);
    } else if (mode === 'preview') {
      openPreview({
        kind: 'pdf',
        url: URL.createObjectURL(built.blob),
        blob: built.blob,
        filename: cleanName,
        subtitle: `${built.count} page(s) • ${forceA4 ? 'Uniform A4 (210×297 mm)' : 'Original Sizes'} • ${formatBytes(built.blob.size)}`,
      });
    } else {
      downloadBlob(built.blob, cleanName);
      notify(`Downloaded "${cleanName}" (${built.count} pages)!`, 'success');
    }
  };

  const selectedCount = pageItems.filter((p) => p.selected).length;

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Merge className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            Merge, Split & Vertical Order PDFs / Images (A4 Uniform)
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            All pages stack vertically for clear ordering—drag or use Up/Down arrows, enforce uniform A4 size, and preview before saving.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer"
          >
            <FilePlus2 className="w-4 h-4" />
            Add PDFs
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf"
            multiple
            onChange={handleFilesAdded}
            className="hidden"
          />

          <button
            onClick={() => imageAddInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-bold transition cursor-pointer"
          >
            <ImagePlus className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            Insert Images
          </button>
          <input
            ref={imageAddInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleImagesAddedToSequence}
            className="hidden"
          />

          {pageItems.length > 0 && (
            <>
              <div className="flex items-center bg-slate-100 dark:bg-slate-800 rounded-xl px-3 py-2 border border-slate-300 dark:border-slate-700">
                <input
                  type="text"
                  value={outputName}
                  onChange={(e) => setOutputName(e.target.value)}
                  className="bg-transparent text-sm font-medium focus:outline-none w-32 sm:w-36"
                />
                <span className="text-xs font-semibold text-slate-500">.pdf</span>
              </div>

              <button
                onClick={() => handleExport('preview')}
                disabled={isBuilding || selectedCount === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 border border-slate-300 dark:border-slate-700 disabled:opacity-50 text-xs font-bold cursor-pointer"
              >
                <Eye className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                Preview
              </button>

              <button
                onClick={() => handleExport('download')}
                disabled={isBuilding || selectedCount === 0}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm transition cursor-pointer"
              >
                <Scissors className="w-4 h-4" />
                Export ({selectedCount})
              </button>

              <button
                onClick={() => handleExport('zip')}
                disabled={isBuilding || selectedCount === 0}
                className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer"
              >
                <PackagePlus className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                + ZIP
              </button>
            </>
          )}
        </div>
      </div>

      {pageItems.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold shadow-sm">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 cursor-pointer text-indigo-700 dark:text-indigo-300 font-bold">
              <input
                type="checkbox"
                checked={forceA4}
                onChange={(e) => setForceA4(e.target.checked)}
                className="rounded accent-indigo-600"
              />
              Same A4 Size for All Pages (210×297 mm + Margins)
            </label>
            <span>
              Pages: <strong>{pageItems.length}</strong> | Selected: <strong className="text-indigo-600">{selectedCount}</strong>
            </span>
            <button onClick={() => selectAll(true)} className="text-indigo-600 hover:underline cursor-pointer">
              Select All
            </button>
            <button onClick={() => selectAll(false)} className="text-slate-500 hover:underline cursor-pointer">
              Deselect All
            </button>
          </div>
          <button onClick={() => setPageItems([])} className="text-rose-600 hover:underline cursor-pointer">
            Clear All
          </button>
        </div>
      )}

      {pageItems.length === 0 ? (
        <div
          onClick={() => fileInputRef.current?.click()}
          className="cursor-pointer bg-white dark:bg-slate-900 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-indigo-500 p-14 text-center flex flex-col items-center justify-center min-h-[360px] transition shadow-sm"
        >
          <div className="w-16 h-16 rounded-2xl bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mb-4">
            <Folders className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-bold mb-1">Drop or Select Multiple PDFs or Images</h3>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md">
            Pages stack vertically from top to bottom—drag rows to arrange order, normalize mixed sizes to A4, or split selected pages.
          </p>
        </div>
      ) : (
        /* Strictly Vertical Single-Column Page Stack */
        <div className="flex flex-col gap-3 max-h-[680px] overflow-y-auto pr-1">
          {pageItems.map((item, idx) => (
            <div
              key={item.id}
              draggable
              onDragStart={() => setDragIndex(idx)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                handleDropReorder(dragIndex, idx);
                setDragIndex(null);
              }}
              className={`rounded-2xl border p-3.5 bg-white dark:bg-slate-900 transition flex items-center gap-4 cursor-grab active:cursor-grabbing ${
                item.selected
                  ? 'border-indigo-500 ring-2 ring-indigo-500/20'
                  : 'border-slate-200 dark:border-slate-800 opacity-65'
              }`}
            >
              <div className="flex items-center gap-2 shrink-0">
                <GripVertical className="w-4 h-4 text-slate-400" />
                <input
                  type="checkbox"
                  checked={item.selected}
                  onChange={() => toggleSelect(item.id)}
                  className="rounded accent-indigo-600 w-4 h-4 cursor-pointer"
                />
                <span className="text-xs font-extrabold w-7">#{idx + 1}</span>
              </div>

              <div
                onClick={() => toggleSelect(item.id)}
                className="cursor-pointer bg-slate-100 dark:bg-slate-950 rounded-xl p-1.5 flex items-center justify-center w-20 h-24 shrink-0 overflow-hidden border border-slate-200 dark:border-slate-800"
              >
                <img
                  src={item.thumbUrl}
                  alt={`Page ${idx + 1}`}
                  style={{ transform: `rotate(${item.rotation}deg)` }}
                  className="max-h-20 max-w-full object-contain shadow transition-transform duration-200 pointer-events-none"
                />
              </div>

              <div className="flex-1 min-w-0">
                <div className="text-sm font-bold truncate">{item.sourceName}</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {item.kind === 'pdf_page' ? `Original Page ${item.pageIndex + 1}` : 'Inserted Image Page'} • Rotation: {item.rotation}°
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => moveItem(idx, -1)}
                  disabled={idx === 0}
                  className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-30 hover:bg-slate-200 cursor-pointer"
                  title="Move Up"
                >
                  <ChevronUp className="w-4 h-4" />
                </button>
                <button
                  onClick={() => moveItem(idx, 1)}
                  disabled={idx === pageItems.length - 1}
                  className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-30 hover:bg-slate-200 cursor-pointer"
                  title="Move Down"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
                <button
                  onClick={() => rotateItem(item.id)}
                  className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 cursor-pointer"
                  title="Rotate 90°"
                >
                  <RotateCw className="w-4 h-4" />
                </button>
                <button
                  onClick={() => removeItem(item.id)}
                  className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                  title="Remove"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// MODULE 4: PASSPORT STUDIO (AUTO FACE-CROP, REALISTIC FILTERS & BG CHANGER)
// ============================================================================

const PASSPORT_PRESETS = [
  { id: 'in_passport', name: 'Indian Passport / Visa (35×45 mm)', wMm: 35, hMm: 45 },
  { id: 'us_visa', name: 'US / OCI / Square (2×2 in / 51×51 mm)', wMm: 51, hMm: 51 },
  { id: 'pan_exam', name: 'PAN / Exam Photo (3.5×2.5 cm / 25×35 mm)', wMm: 25, hMm: 35 },
  { id: 'sig_box', name: 'Exam Signature Box (3.5×1.5 cm / 35×15 mm)', wMm: 35, hMm: 15 },
];

const SHEET_PRESETS = [
  { id: '4x6', name: '4×6 Inch Photo Paper (102×152 mm)', wMm: 152.4, hMm: 101.6 },
  { id: 'a4', name: 'A4 Sheet (210×297 mm)', wMm: 210, hMm: 297 },
];

const STUDIO_PORTRAIT_FILTERS = [
  { id: 'studio_natural', label: 'Studio Natural (Auto)', css: 'brightness(105%) contrast(106%) saturate(106%)' },
  { id: 'warm_glow', label: 'Warm Studio Portrait', css: 'brightness(107%) contrast(105%) saturate(112%) sepia(6%)' },
  { id: 'crisp_id', label: 'Crisp Official ID', css: 'brightness(104%) contrast(114%) saturate(98%)' },
  { id: 'soft_bright', label: 'Soft Bright Skin', css: 'brightness(111%) contrast(102%) saturate(104%)' },
  { id: 'original', label: 'Original Unfiltered', css: 'none' },
];

const PassportMakerModule = ({ notify, onAddToBatch, openPreview, setGlobalLoader }) => {
  const [activeSubTab, setActiveSubTab] = useState('passport');

  // Passport state (with Auto Face-Crop & Studio Portrait Filters)
  const [photoSrc, setPhotoSrc] = useState(null);
  const [presetId, setPresetId] = useState('in_passport');
  const [autoFaceCrop, setAutoFaceCrop] = useState(true);
  const [studioFilterId, setStudioFilterId] = useState('studio_natural');
  const [zoom, setZoom] = useState(1.1);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [brightness, setBrightness] = useState(4);
  const [contrast, setContrast] = useState(6);
  const [borderWidth, setBorderWidth] = useState(2);
  const [sheetId, setSheetId] = useState('4x6');
  const [copyCount, setCopyCount] = useState(8);
  const [showCutGuides, setShowCutGuides] = useState(true);
  const passportDragRef = useRef({ dragging: false, startX: 0, startY: 0, origX: 0, origY: 0 });

  // Precision Hair-Safe Background Changer state
  const [bgTargetSrc, setBgTargetSrc] = useState(null);
  const [cutoutPngUrl, setCutoutPngUrl] = useState(null);
  const [keyColorHex, setKeyColorHex] = useState('#ffffff');
  const [tolerance, setTolerance] = useState(32);
  const [softness, setSoftness] = useState(16);
  const [defringeStrength, setDefringeStrength] = useState(0.85);
  const [protectInterior, setProtectInterior] = useState(true);
  const [eyedropperMode, setEyedropperMode] = useState(false);

  const [bgMode, setBgMode] = useState('color');
  const [bgColorHex, setBgColorHex] = useState('#1d4ed8');
  const [bgImageSrc, setBgImageSrc] = useState(null);
  const [fgScale, setFgScale] = useState(1.0);
  const [fgOffsetX, setFgOffsetX] = useState(0);
  const [fgOffsetY, setFgOffsetY] = useState(0);
  const [bgResultUrl, setBgResultUrl] = useState(null);
  const [isBgProcessing, setIsBgProcessing] = useState(false);

  const bgPreviewImgRef = useRef(null);
  const fgDragRef = useRef({ dragging: false, startX: 0, startY: 0, origX: 0, origY: 0 });

  // Signature Cleaner state
  const [sigSrc, setSigSrc] = useState(null);
  const [sigThreshold, setSigThreshold] = useState(165);
  const [sigInkDarkness, setSigInkDarkness] = useState(35);
  const [sigTransparent, setSigTransparent] = useState(false);

  const photoInputRef = useRef(null);
  const sigInputRef = useRef(null);
  const bgTargetInputRef = useRef(null);
  const bgCustomImgInputRef = useRef(null);

  const activePreset = useMemo(
    () => PASSPORT_PRESETS.find((p) => p.id === presetId) || PASSPORT_PRESETS[0],
    [presetId]
  );

  const activeSheet = useMemo(
    () => SHEET_PRESETS.find((s) => s.id === sheetId) || SHEET_PRESETS[0],
    [sheetId]
  );

  const runAutoFaceFraming = useCallback(
    async (srcUrl, targetPreset = activePreset) => {
      if (!srcUrl) return;
      setGlobalLoader({ active: true, percent: 45, label: 'Auto-detecting face & framing passport crop...' });
      try {
        const framing = await detectFaceFramingForPassport(
          srcUrl,
          targetPreset.wMm / targetPreset.hMm
        );
        setZoom(framing.zoom);
        setOffsetX(framing.offsetX);
        setOffsetY(framing.offsetY);
      } finally {
        setGlobalLoader({ active: false, percent: 100, label: '' });
      }
    },
    [activePreset, setGlobalLoader]
  );

  const handlePassportPhotoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setGlobalLoader({ active: true, percent: 20, label: 'Uploading portrait photo...' });
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = reader.result;
      setPhotoSrc(dataUrl);
      if (autoFaceCrop) {
        await runAutoFaceFraming(dataUrl, activePreset);
        notify('Auto-cropped face to passport proportions & applied Studio filter!', 'success');
      } else {
        setGlobalLoader({ active: false, percent: 100, label: '' });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // 1. Upload subject photo -> automatically detect its own background color
  const handleBgTargetUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setGlobalLoader({ active: true, percent: 25, label: 'Detecting background & isolating hair edges...' });
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = reader.result;
      setBgTargetSrc(dataUrl);
      setFgScale(1.0);
      setFgOffsetX(0);
      setFgOffsetY(0);
      const detectedHex = await detectDominantBackgroundHex(dataUrl);
      setKeyColorHex(detectedHex);
      setGlobalLoader({ active: false, percent: 100, label: '' });
      notify(`Auto-detected background color (${detectedHex.toUpperCase()})!`, 'success');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  useEffect(() => {
    let active = true;
    async function runCutout() {
      if (!bgTargetSrc) {
        setCutoutPngUrl(null);
        return;
      }
      setIsBgProcessing(true);
      try {
        const pngUrl = await extractForegroundCutout({
          fgDataUrl: bgTargetSrc,
          keyColorHex,
          tolerance,
          softness,
          protectInterior,
          defringeStrength,
        });
        if (active) setCutoutPngUrl(pngUrl);
      } finally {
        if (active) setIsBgProcessing(false);
      }
    }
    runCutout();
    return () => {
      active = false;
    };
  }, [bgTargetSrc, keyColorHex, tolerance, softness, protectInterior, defringeStrength]);

  useEffect(() => {
    let active = true;
    async function runComposite() {
      if (!cutoutPngUrl) {
        setBgResultUrl(null);
        return;
      }
      const resUrl = await compositeCutoutOnBackground({
        cutoutPngUrl,
        bgMode,
        bgColorHex,
        bgImageDataUrl: bgImageSrc,
        fgScale,
        fgOffsetX,
        fgOffsetY,
      });
      if (active) setBgResultUrl(resUrl);
    }
    runComposite();
    return () => {
      active = false;
    };
  }, [cutoutPngUrl, bgMode, bgColorHex, bgImageSrc, fgScale, fgOffsetX, fgOffsetY]);

  const handlePreviewClickEyedropper = async (e) => {
    if (!eyedropperMode || !bgTargetSrc || !bgPreviewImgRef.current) return;
    const rect = bgPreviewImgRef.current.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

    const img = await loadImage(bgTargetSrc);
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const sx = Math.min(img.width - 1, Math.floor(nx * img.width));
    const sy = Math.min(img.height - 1, Math.floor(ny * img.height));
    const p = ctx.getImageData(sx, sy, 1, 1).data;
    const picked = rgbToHex(p[0], p[1], p[2]);
    setKeyColorHex(picked);
    setEyedropperMode(false);
    notify(`Sampled background color ${picked.toUpperCase()} from clicked spot!`, 'success');
  };

  const applyColorFromReferenceImage = async () => {
    if (!bgImageSrc) return;
    const hex = await detectDominantBackgroundHex(bgImageSrc);
    setBgColorHex(hex);
    setBgMode('color');
    notify(`Extracted background color ${hex.toUpperCase()} from reference photo!`, 'success');
  };

  const startFgDrag = (e) => {
    if (eyedropperMode) return;
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    fgDragRef.current = {
      dragging: true,
      startX: clientX,
      startY: clientY,
      origX: fgOffsetX,
      origY: fgOffsetY,
    };
  };

  const moveFgDrag = (e) => {
    if (!fgDragRef.current.dragging || !bgPreviewImgRef.current) return;
    const rect = bgPreviewImgRef.current.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    const dx = (clientX - fgDragRef.current.startX) / Math.max(100, rect.width);
    const dy = (clientY - fgDragRef.current.startY) / Math.max(100, rect.height);
    setFgOffsetX(Math.max(-0.5, Math.min(0.5, +(fgDragRef.current.origX + dx).toFixed(3))));
    setFgOffsetY(Math.max(-0.5, Math.min(0.5, +(fgDragRef.current.origY + dy).toFixed(3))));
  };

  const endFgDrag = () => {
    fgDragRef.current.dragging = false;
  };

  const sendBgResultToPassport = async () => {
    if (!bgResultUrl) return;
    setPhotoSrc(bgResultUrl);
    setActiveSubTab('passport');
    if (autoFaceCrop) {
      await runAutoFaceFraming(bgResultUrl, activePreset);
    }
    notify('Sent updated portrait & auto-framed face for Passport Sheet!', 'success');
  };

  // Passport Canvas Builders with Studio Filter Presets
  const renderSinglePassportCanvas = useCallback(async () => {
    if (!photoSrc) return null;
    const img = await loadImage(photoSrc);
    const dpi = 300;
    const mmToPx = (mm) => Math.round((mm / 25.4) * dpi);

    const targetW = mmToPx(activePreset.wMm);
    const targetH = mmToPx(activePreset.hMm);

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);

    const baseScale = Math.max(targetW / img.width, targetH / img.height);
    const drawW = img.width * baseScale * zoom;
    const drawH = img.height * baseScale * zoom;
    const drawX = (targetW - drawW) / 2 + (offsetX / 100) * targetW;
    const drawY = (targetH - drawH) / 2 + (offsetY / 100) * targetH;

    const studioObj =
      STUDIO_PORTRAIT_FILTERS.find((f) => f.id === studioFilterId) || STUDIO_PORTRAIT_FILTERS[0];
    const baseFilter = studioObj.css === 'none' ? '' : `${studioObj.css} `;

    ctx.save();
    ctx.filter = `${baseFilter}brightness(${100 + brightness}%) contrast(${100 + contrast}%)`;
    ctx.drawImage(img, drawX, drawY, drawW, drawH);
    ctx.restore();

    if (borderWidth > 0) {
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = borderWidth * 2;
      ctx.strokeRect(
        borderWidth,
        borderWidth,
        targetW - borderWidth * 2,
        targetH - borderWidth * 2
      );
    }

    return canvas;
  }, [photoSrc, activePreset, zoom, offsetX, offsetY, brightness, contrast, borderWidth, studioFilterId]);

  const renderPrintSheetCanvas = useCallback(async () => {
    const singleCanvas = await renderSinglePassportCanvas();
    if (!singleCanvas) return null;

    const dpi = 300;
    const mmToPx = (mm) => Math.round((mm / 25.4) * dpi);

    const sheetW = mmToPx(activeSheet.wMm);
    const sheetH = mmToPx(activeSheet.hMm);
    const margin = mmToPx(4);
    const gap = mmToPx(3);

    const canvas = document.createElement('canvas');
    canvas.width = sheetW;
    canvas.height = sheetH;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, sheetW, sheetH);

    const cellW = singleCanvas.width;
    const cellH = singleCanvas.height;

    const cols = Math.max(1, Math.floor((sheetW - margin * 2 + gap) / (cellW + gap)));
    const rows = Math.max(1, Math.floor((sheetH - margin * 2 + gap) / (cellH + gap)));
    const maxFit = cols * rows;
    const countToDraw = Math.min(copyCount, maxFit);

    let drawn = 0;
    for (let r = 0; r < rows && drawn < countToDraw; r++) {
      for (let c = 0; c < cols && drawn < countToDraw; c++) {
        const x = margin + c * (cellW + gap);
        const y = margin + r * (cellH + gap);
        ctx.drawImage(singleCanvas, x, y);

        if (showCutGuides) {
          ctx.save();
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([8, 6]);
          ctx.strokeRect(x - 3, y - 3, cellW + 6, cellH + 6);
          ctx.restore();
        }
        drawn++;
      }
    }

    return { canvas, drawn, maxFit };
  }, [renderSinglePassportCanvas, activeSheet, copyCount, showCutGuides]);

  const [singlePreviewUrl, setSinglePreviewUrl] = useState(null);
  const [sheetPreviewUrl, setSheetPreviewUrl] = useState(null);
  const [sheetStats, setSheetStats] = useState({ drawn: 0, maxFit: 8 });

  useEffect(() => {
    let active = true;
    async function updatePreviews() {
      if (!photoSrc) {
        setSinglePreviewUrl(null);
        setSheetPreviewUrl(null);
        return;
      }
      const single = await renderSinglePassportCanvas();
      const sheetObj = await renderPrintSheetCanvas();
      if (!active) return;
      if (single) setSinglePreviewUrl(single.toDataURL('image/jpeg', 0.95));
      if (sheetObj) {
        setSheetPreviewUrl(sheetObj.canvas.toDataURL('image/jpeg', 0.94));
        setSheetStats({ drawn: sheetObj.drawn, maxFit: sheetObj.maxFit });
      }
    }
    updatePreviews();
    return () => {
      active = false;
    };
  }, [photoSrc, renderSinglePassportCanvas, renderPrintSheetCanvas]);

  const downloadSinglePhoto = async (sendToZip = false, previewOnly = false) => {
    const canvas = await renderSinglePassportCanvas();
    if (!canvas) return;
    canvas.toBlob(
      (blob) => {
        const name = `Passport_Photo_${activePreset.id}_300DPI.jpg`;
        if (sendToZip) {
          onAddToBatch(blob, name);
        } else if (previewOnly) {
          openPreview({
            kind: 'image',
            url: URL.createObjectURL(blob),
            blob,
            filename: name,
            subtitle: `300 DPI Passport Photo (${activePreset.wMm}×${activePreset.hMm} mm)`,
          });
        } else {
          downloadBlob(blob, name);
          notify('Downloaded single 300 DPI passport photo!', 'success');
        }
      },
      'image/jpeg',
      0.96
    );
  };

  const downloadPrintSheet = async (format = 'jpg', sendToZip = false, previewOnly = false) => {
    const sheetObj = await renderPrintSheetCanvas();
    if (!sheetObj) return;
    if (format === 'jpg') {
      sheetObj.canvas.toBlob(
        (blob) => {
          const name = `Print_Sheet_${activeSheet.id}_${sheetObj.drawn}copies.jpg`;
          if (sendToZip) {
            onAddToBatch(blob, name);
          } else if (previewOnly) {
            openPreview({
              kind: 'image',
              url: URL.createObjectURL(blob),
              blob,
              filename: name,
              subtitle: `${sheetObj.drawn} copies on ${activeSheet.name}`,
            });
          } else {
            downloadBlob(blob, name);
            notify(`Downloaded ${sheetObj.drawn}-copy JPG print sheet!`, 'success');
          }
        },
        'image/jpeg',
        0.96
      );
    } else {
      const pdfDoc = await PDFDocument.create();
      const jpgBytes = dataURLToUint8Array(sheetObj.canvas.toDataURL('image/jpeg', 0.96));
      const img = await pdfDoc.embedJpg(jpgBytes);
      const ptW = activeSheet.wMm * 2.83465;
      const ptH = activeSheet.hMm * 2.83465;
      const page = pdfDoc.addPage([ptW, ptH]);
      page.drawImage(img, { x: 0, y: 0, width: ptW, height: ptH });
      const pdfBytes = await pdfDoc.save();
      const blob = new Blob([pdfBytes], { type: 'application/pdf' });
      const name = `Print_Sheet_${activeSheet.id}_${sheetObj.drawn}copies.pdf`;
      if (sendToZip) {
        onAddToBatch(blob, name);
      } else if (previewOnly) {
        openPreview({
          kind: 'pdf',
          url: URL.createObjectURL(blob),
          blob,
          filename: name,
          subtitle: `${sheetObj.drawn} copies on ${activeSheet.name}`,
        });
      } else {
        downloadBlob(blob, name);
        notify(`Downloaded ${sheetObj.drawn}-copy printable PDF sheet!`, 'success');
      }
    }
  };

  const [cleanedSigUrl, setCleanedSigUrl] = useState(null);

  useEffect(() => {
    let active = true;
    async function runCleanSig() {
      if (!sigSrc) {
        setCleanedSigUrl(null);
        return;
      }
      const url = await cleanSignatureImage(sigSrc, sigThreshold, sigInkDarkness, sigTransparent);
      if (active) setCleanedSigUrl(url);
    }
    runCleanSig();
    return () => {
      active = false;
    };
  }, [sigSrc, sigThreshold, sigInkDarkness, sigTransparent]);

  const bgOutputIsPng = bgMode === 'transparent';
  const bgOutputFilename = bgOutputIsPng ? 'Cutout_Transparent.png' : 'BG_Replaced_Photo.jpg';
  const bgOutputMime = bgOutputIsPng ? 'image/png' : 'image/jpeg';

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <UserSquare2 className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            Passport Auto-Face Studio, Hair-Safe BG & Signature Cleaner
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Upload any casual photo—auto-crops the face to official passport dimensions with studio portrait filters, or swap backgrounds cleanly.
          </p>
        </div>

        <div className="flex flex-wrap bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700 self-start">
          {[
            { id: 'passport', label: 'Passport Auto-Crop' },
            { id: 'bgchanger', label: 'BG Changer (Hair-Safe)' },
            { id: 'signature', label: 'Signature Cleaner' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setActiveSubTab(t.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                activeSubTab === t.id
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* SUB-TAB: PASSPORT PHOTO WITH AUTO FACE CROP & STUDIO FILTERS */}
      {activeSubTab === 'passport' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <button
              onClick={() => photoInputRef.current?.click()}
              className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              {photoSrc ? 'Upload Another Photo' : 'Upload Any Photo (Auto Face-Crop)'}
            </button>
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              onChange={handlePassportPhotoUpload}
              className="hidden"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 bg-indigo-50/70 dark:bg-indigo-950/40 px-3.5 py-2.5 rounded-xl border border-indigo-200 dark:border-indigo-800">
              <label className="inline-flex items-center gap-2 text-xs font-bold text-indigo-800 dark:text-indigo-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoFaceCrop}
                  onChange={(e) => setAutoFaceCrop(e.target.checked)}
                  className="rounded accent-indigo-600"
                />
                Auto Face-Crop on Upload
              </label>

              {photoSrc && (
                <button
                  onClick={() => runAutoFaceFraming(photoSrc, activePreset)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 cursor-pointer"
                >
                  <Wand2 className="w-3 h-3" />
                  Re-Center Face
                </button>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                1. Official Photo Size Standard (300 DPI)
              </label>
              <select
                value={presetId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setPresetId(nextId);
                  const nextPreset = PASSPORT_PRESETS.find((p) => p.id === nextId) || PASSPORT_PRESETS[0];
                  if (photoSrc && autoFaceCrop) {
                    runAutoFaceFraming(photoSrc, nextPreset);
                  }
                }}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm font-semibold"
              >
                {PASSPORT_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                2. Studio Portrait Filter (Realistic Look)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {STUDIO_PORTRAIT_FILTERS.map((flt) => (
                  <button
                    key={flt.id}
                    onClick={() => setStudioFilterId(flt.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      studioFilterId === flt.id
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {flt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                3. Fine-Tune Framing & Lighting
              </div>

              <div>
                <div className="flex justify-between text-xs font-medium mb-1">
                  <span>Zoom</span>
                  <span>{Math.round(zoom * 100)}%</span>
                </div>
                <input
                  type="range"
                  min="0.6"
                  max="2.6"
                  step="0.05"
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  className="w-full accent-indigo-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between text-xs font-medium mb-1">
                    <span>Pan X</span>
                    <span>{offsetX}%</span>
                  </div>
                  <input
                    type="range"
                    min="-40"
                    max="40"
                    value={offsetX}
                    onChange={(e) => setOffsetX(Number(e.target.value))}
                    className="w-full accent-indigo-600"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs font-medium mb-1">
                    <span>Pan Y</span>
                    <span>{offsetY}%</span>
                  </div>
                  <input
                    type="range"
                    min="-40"
                    max="40"
                    value={offsetY}
                    onChange={(e) => setOffsetY(Number(e.target.value))}
                    className="w-full accent-indigo-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between text-xs font-medium mb-1">
                    <span>Brightness</span>
                    <span>+{brightness}%</span>
                  </div>
                  <input
                    type="range"
                    min="-30"
                    max="40"
                    value={brightness}
                    onChange={(e) => setBrightness(Number(e.target.value))}
                    className="w-full accent-indigo-600"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs font-medium mb-1">
                    <span>Contrast</span>
                    <span>+{contrast}%</span>
                  </div>
                  <input
                    type="range"
                    min="-30"
                    max="40"
                    value={contrast}
                    onChange={(e) => setContrast(Number(e.target.value))}
                    className="w-full accent-indigo-600"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-xs font-medium">Photo Border (px)</span>
                <input
                  type="number"
                  min="0"
                  max="10"
                  value={borderWidth}
                  onChange={(e) => setBorderWidth(Number(e.target.value))}
                  className="w-16 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold text-center"
                />
              </div>
            </div>

            <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                4. Print Sheet Layout
              </div>

              <select
                value={sheetId}
                onChange={(e) => setSheetId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-semibold"
              >
                {SHEET_PRESETS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium">Copies:</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[4, 6, 8, 12, 16, 24].map((cnt) => (
                    <button
                      key={cnt}
                      onClick={() => setCopyCount(cnt)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                        copyCount === cnt
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800'
                      }`}
                    >
                      {cnt}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={showCutGuides}
                  onChange={(e) => setShowCutGuides(e.target.checked)}
                  className="rounded accent-indigo-600"
                />
                Include dashed scissor cutting guides
              </label>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-5">
            {!photoSrc ? (
              <div
                onClick={() => photoInputRef.current?.click()}
                className="cursor-pointer bg-white dark:bg-slate-900 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-indigo-500 p-12 text-center flex flex-col items-center justify-center min-h-[420px] shadow-sm"
              >
                <Contact2 className="w-12 h-12 text-indigo-600 dark:text-indigo-400 mb-3" />
                <h3 className="text-lg font-bold mb-1">Upload Any Casual or Portrait Photo</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 max-w-sm">
                  Automatically crops the face into official passport framing, applies natural studio lighting filters, and builds 300 DPI print sheets.
                </p>
              </div>
            ) : (
              <>
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    {singlePreviewUrl && (
                      <div
                        onMouseDown={(e) => {
                          passportDragRef.current = {
                            dragging: true,
                            startX: e.clientX,
                            startY: e.clientY,
                            origX: offsetX,
                            origY: offsetY,
                          };
                        }}
                        onMouseMove={(e) => {
                          if (!passportDragRef.current.dragging) return;
                          const dx = Math.round((e.clientX - passportDragRef.current.startX) * 0.5);
                          const dy = Math.round((e.clientY - passportDragRef.current.startY) * 0.5);
                          setOffsetX(Math.max(-40, Math.min(40, passportDragRef.current.origX + dx)));
                          setOffsetY(Math.max(-40, Math.min(40, passportDragRef.current.origY + dy)));
                        }}
                        onMouseUp={() => {
                          passportDragRef.current.dragging = false;
                        }}
                        onMouseLeave={() => {
                          passportDragRef.current.dragging = false;
                        }}
                        title="Drag to fine-tune face position"
                        className="cursor-grab active:cursor-grabbing select-none"
                      >
                        <img
                          src={singlePreviewUrl}
                          alt="Single Passport"
                          draggable={false}
                          className="h-28 w-auto rounded shadow border border-slate-200"
                        />
                      </div>
                    )}
                    <div>
                      <div className="text-sm font-bold">Auto-Cropped Passport Copy (300 DPI)</div>
                      <div className="text-xs text-slate-500">
                        {activePreset.wMm}×{activePreset.hMm} mm • Drag photo to fine-tune
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => downloadSinglePhoto(false, true)}
                      className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 text-indigo-600" />
                      Preview
                    </button>
                    <button
                      onClick={() => downloadSinglePhoto(false, false)}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      JPG
                    </button>
                    <button
                      onClick={() => downloadSinglePhoto(true, false)}
                      className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer"
                      title="Add to Batch ZIP"
                    >
                      <PackagePlus className="w-4 h-4 text-indigo-600" />
                    </button>
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-bold">
                        Print Sheet ({sheetStats.drawn} of {sheetStats.maxFit} max slots)
                      </div>
                      <div className="text-xs text-slate-500">{activeSheet.name}</div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => downloadPrintSheet('pdf', false, true)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5 text-indigo-600" />
                        Preview
                      </button>
                      <button
                        onClick={() => downloadPrintSheet('jpg', false, false)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        Sheet JPG
                      </button>
                      <button
                        onClick={() => downloadPrintSheet('pdf', false, false)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Print PDF
                      </button>
                      <button
                        onClick={() => downloadPrintSheet('pdf', true, false)}
                        className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer"
                      >
                        <PackagePlus className="w-4 h-4 text-indigo-600" />
                      </button>
                    </div>
                  </div>

                  <div className="bg-slate-100 dark:bg-slate-950 rounded-xl p-4 flex items-center justify-center overflow-auto">
                    {sheetPreviewUrl && (
                      <img
                        src={sheetPreviewUrl}
                        alt="Print Sheet Preview"
                        className="max-h-[380px] w-auto rounded shadow-md border border-slate-300"
                      />
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB: HAIR-SAFE PRECISION BACKGROUND CHANGER */}
      {activeSubTab === 'bgchanger' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <button
              onClick={() => bgTargetInputRef.current?.click()}
              className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer shadow-sm"
            >
              <Upload className="w-4 h-4" />
              {bgTargetSrc ? 'Change Subject Photo' : 'Upload Photo (Auto-Detects BG)'}
            </button>
            <input
              ref={bgTargetInputRef}
              type="file"
              accept="image/*"
              onChange={handleBgTargetUpload}
              className="hidden"
            />

            <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  1. Detected Source Background
                </label>
                {bgTargetSrc && (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={async () => {
                        const hex = await detectDominantBackgroundHex(bgTargetSrc);
                        setKeyColorHex(hex);
                        notify(`Re-detected background color ${hex.toUpperCase()}`, 'info');
                      }}
                      className="text-xs font-bold text-indigo-600 hover:underline cursor-pointer"
                    >
                      Auto-Pick
                    </button>
                    <button
                      onClick={() => setEyedropperMode((v) => !v)}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-bold cursor-pointer ${
                        eyedropperMode
                          ? 'bg-amber-500 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <Pipette className="w-3 h-3" />
                      {eyedropperMode ? 'Click Photo...' : 'Pick Spot'}
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={keyColorHex}
                  onChange={(e) => setKeyColorHex(e.target.value)}
                  className="w-10 h-10 rounded-lg cursor-pointer border border-slate-300 bg-transparent"
                />
                <input
                  type="text"
                  value={keyColorHex}
                  onChange={(e) => setKeyColorHex(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-mono font-bold uppercase"
                />
              </div>

              <div className="space-y-2.5 pt-1">
                <div>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span>Color Match Tolerance</span>
                    <span>{tolerance}</span>
                  </div>
                  <input
                    type="range"
                    min="8"
                    max="95"
                    value={tolerance}
                    onChange={(e) => setTolerance(Number(e.target.value))}
                    className="w-full accent-indigo-600"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span>Hair Edge Feathering</span>
                    <span>{softness}</span>
                  </div>
                  <input
                    type="range"
                    min="2"
                    max="45"
                    value={softness}
                    onChange={(e) => setSoftness(Number(e.target.value))}
                    className="w-full accent-indigo-600"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span>White Hair-Halo Removal</span>
                    <span>{Math.round(defringeStrength * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={defringeStrength}
                    onChange={(e) => setDefringeStrength(Number(e.target.value))}
                    className="w-full accent-indigo-600"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={protectInterior}
                    onChange={(e) => setProtectInterior(e.target.checked)}
                    className="rounded accent-indigo-600"
                  />
                  Protect eyes, teeth & white clothes inside subject
                </label>
              </div>
            </div>

            <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                2. New Background & Subject Position
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  onClick={() => setBgMode('color')}
                  className={`py-2 px-2 rounded-xl text-xs font-bold border cursor-pointer ${
                    bgMode === 'color'
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <Palette className="w-3.5 h-3.5 inline mr-1" />
                  RGB Color
                </button>
                <button
                  onClick={() => setBgMode('image')}
                  className={`py-2 px-2 rounded-xl text-xs font-bold border cursor-pointer ${
                    bgMode === 'image'
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5 inline mr-1" />
                  Photo BG
                </button>
                <button
                  onClick={() => setBgMode('transparent')}
                  className={`py-2 px-2 rounded-xl text-xs font-bold border cursor-pointer ${
                    bgMode === 'transparent'
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  PNG Cutout
                </button>
              </div>

              {bgMode === 'color' && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={bgColorHex}
                      onChange={(e) => setBgColorHex(e.target.value)}
                      className="w-10 h-10 rounded-lg cursor-pointer border border-slate-300 bg-transparent"
                    />
                    <input
                      type="text"
                      value={bgColorHex}
                      onChange={(e) => setBgColorHex(e.target.value)}
                      className="flex-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-mono font-bold uppercase"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {['#ffffff', '#1d4ed8', '#0284c7', '#dc2626', '#cbd5e1', '#0f172a'].map((presetHex) => (
                      <button
                        key={presetHex}
                        onClick={() => setBgColorHex(presetHex)}
                        className="w-6 h-6 rounded-full border border-slate-300 dark:border-slate-600 cursor-pointer shadow-xs"
                        style={{ backgroundColor: presetHex }}
                        title={presetHex}
                      />
                    ))}
                  </div>
                </div>
              )}

              {bgMode === 'image' && (
                <div className="space-y-2">
                  <button
                    onClick={() => bgCustomImgInputRef.current?.click()}
                    className="w-full py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
                  >
                    {bgImageSrc ? 'Change Reference / Background Image' : 'Upload Background / Color Reference Image'}
                  </button>
                  <input
                    ref={bgCustomImgInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = () => setBgImageSrc(reader.result);
                      reader.readAsDataURL(file);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />

                  {bgImageSrc && (
                    <button
                      onClick={applyColorFromReferenceImage}
                      className="w-full py-2 px-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-bold hover:bg-indigo-100 cursor-pointer"
                    >
                      Use Background Color From This Image Instead
                    </button>
                  )}
                </div>
              )}

              {bgTargetSrc && (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span>Subject Size ({Math.round(fgScale * 100)}%)</span>
                    <button
                      onClick={() => {
                        setFgScale(1.0);
                        setFgOffsetX(0);
                        setFgOffsetY(0);
                      }}
                      className="text-indigo-600 hover:underline font-bold cursor-pointer"
                    >
                      Reset Position
                    </button>
                  </div>
                  <input
                    type="range"
                    min="0.4"
                    max="1.8"
                    step="0.02"
                    value={fgScale}
                    onChange={(e) => setFgScale(Number(e.target.value))}
                    className="w-full accent-indigo-600"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between gap-4">
            {!bgTargetSrc ? (
              <div
                onClick={() => bgTargetInputRef.current?.click()}
                className="cursor-pointer border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-indigo-500 rounded-2xl p-12 text-center flex flex-col items-center justify-center min-h-[380px]"
              >
                <Sparkles className="w-12 h-12 text-indigo-600 dark:text-indigo-400 mb-3" />
                <h3 className="text-lg font-bold mb-1">Auto Background Detection & Hair-Safe Cutout</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 max-w-sm">
                  Upload any photo. The background color is detected automatically with hair-halo removal, and you can drag the subject freely over any color or photo.
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <Move className="w-3.5 h-3.5 text-indigo-600" />
                    {eyedropperMode
                      ? 'Click anywhere on the background in the image to sample its exact color'
                      : 'Drag subject directly on the canvas to position'}
                  </span>
                  <span>
                    Offset: {Math.round(fgOffsetX * 100)}%, {Math.round(fgOffsetY * 100)}%
                  </span>
                </div>

                <div
                  onMouseDown={startFgDrag}
                  onMouseMove={moveFgDrag}
                  onMouseUp={endFgDrag}
                  onMouseLeave={endFgDrag}
                  onTouchStart={startFgDrag}
                  onTouchMove={moveFgDrag}
                  onTouchEnd={endFgDrag}
                  onClick={handlePreviewClickEyedropper}
                  style={{
                    backgroundImage:
                      bgMode === 'transparent'
                        ? 'linear-gradient(45deg, #cbd5e1 25%, transparent 25%), linear-gradient(-45deg, #cbd5e1 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #cbd5e1 75%), linear-gradient(-45deg, transparent 75%, #cbd5e1 75%)'
                        : undefined,
                    backgroundSize: '20px 20px',
                    backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
                  }}
                  className={`relative bg-slate-100 dark:bg-slate-950 rounded-xl p-4 flex items-center justify-center min-h-[380px] max-h-[500px] overflow-hidden border border-slate-200 dark:border-slate-800 select-none ${
                    eyedropperMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
                  }`}
                >
                  {isBgProcessing && (
                    <span className="absolute top-3 right-3 z-10 bg-slate-900 text-white text-xs font-semibold px-3 py-1 rounded-full">
                      Refining hair edges...
                    </span>
                  )}
                  {bgResultUrl && (
                    <img
                      ref={bgPreviewImgRef}
                      src={bgResultUrl}
                      alt="Background Changed Result"
                      draggable={false}
                      className="max-h-[450px] w-auto object-contain rounded shadow-md pointer-events-none"
                    />
                  )}
                </div>

                {bgResultUrl && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      onClick={sendBgResultToPassport}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-bold cursor-pointer hover:bg-indigo-100"
                    >
                      <UserSquare2 className="w-4 h-4" />
                      Use in Passport Auto-Crop →
                    </button>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => {
                          const blob = new Blob([dataURLToUint8Array(bgResultUrl)], {
                            type: bgOutputMime,
                          });
                          openPreview({
                            kind: 'image',
                            url: URL.createObjectURL(blob),
                            blob,
                            filename: bgOutputFilename,
                            subtitle: `${bgOutputIsPng ? 'Transparent PNG' : 'High-Res JPG'} • ${formatBytes(blob.size)}`,
                          });
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
                      >
                        <Eye className="w-4 h-4 text-indigo-600" />
                        Preview
                      </button>
                      <button
                        onClick={() => {
                          const blob = new Blob([dataURLToUint8Array(bgResultUrl)], {
                            type: bgOutputMime,
                          });
                          downloadBlob(blob, bgOutputFilename);
                          notify(`Downloaded "${bgOutputFilename}"!`, 'success');
                        }}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                        Download {bgOutputIsPng ? 'PNG' : 'JPG'}
                      </button>
                      <button
                        onClick={() => {
                          const blob = new Blob([dataURLToUint8Array(bgResultUrl)], {
                            type: bgOutputMime,
                          });
                          onAddToBatch(blob, bgOutputFilename);
                        }}
                        className="px-3 py-2.5 rounded-xl bg-slate-200 dark:bg-slate-700 text-xs font-bold cursor-pointer"
                        title="Add to Batch ZIP"
                      >
                        <PackagePlus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB: SIGNATURE CLEANER */}
      {activeSubTab === 'signature' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="font-bold text-base">Handwritten Signature Background Cleaner</h3>
              <p className="text-xs text-slate-500">
                Strip paper shadows and export a crisp pure-white or transparent PNG signature.
              </p>
            </div>
            <button
              onClick={() => sigInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              Upload Signature Photo
            </button>
            <input
              ref={sigInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => setSigSrc(reader.result);
                reader.readAsDataURL(file);
                e.target.value = '';
              }}
              className="hidden"
            />
          </div>

          {sigSrc && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
              <div className="md:col-span-4 space-y-4 bg-slate-50 dark:bg-slate-800/50 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
                <div>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span>Background Cleanup Threshold</span>
                    <span>{sigThreshold}</span>
                  </div>
                  <input
                    type="range"
                    min="80"
                    max="240"
                    value={sigThreshold}
                    onChange={(e) => setSigThreshold(Number(e.target.value))}
                    className="w-full accent-indigo-600"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span>Ink Darkness Boost</span>
                    <span>{sigInkDarkness}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="90"
                    value={sigInkDarkness}
                    onChange={(e) => setSigInkDarkness(Number(e.target.value))}
                    className="w-full accent-indigo-600"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sigTransparent}
                    onChange={(e) => setSigTransparent(e.target.checked)}
                    className="rounded accent-indigo-600"
                  />
                  Transparent Background (PNG)
                </label>

                {cleanedSigUrl && (
                  <div className="flex gap-2">
                    <button
                      onClick={() => {
                        const bytes = dataURLToUint8Array(cleanedSigUrl);
                        downloadBlob(
                          new Blob([bytes], { type: 'image/png' }),
                          'Cleaned_Signature.png'
                        );
                        notify('Downloaded cleaned signature PNG!', 'success');
                      }}
                      className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      Download PNG
                    </button>
                    <button
                      onClick={() => {
                        const bytes = dataURLToUint8Array(cleanedSigUrl);
                        onAddToBatch(
                          new Blob([bytes], { type: 'image/png' }),
                          'Cleaned_Signature.png'
                        );
                      }}
                      className="px-3 py-2.5 rounded-xl bg-slate-200 dark:bg-slate-700 text-xs font-bold cursor-pointer"
                    >
                      <PackagePlus className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              <div className="md:col-span-8 bg-slate-100 dark:bg-slate-950 rounded-xl p-6 border border-slate-200 dark:border-slate-700 flex items-center justify-center min-h-[220px]">
                {cleanedSigUrl && (
                  <img
                    src={cleanedSigUrl}
                    alt="Cleaned Signature"
                    className="max-h-48 object-contain"
                  />
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// MODULE 5: TARGET KB/MB SIZE REDUCER & ADJUSTER
// ============================================================================

const PORTAL_PRESETS = [
  { id: 'under50', label: 'Under 50 KB', targetKb: 48, mode: 'max' },
  { id: 'under100', label: 'Under 100 KB', targetKb: 95, mode: 'max' },
  { id: 'photo20_50', label: '20–50 KB Photo', targetKb: 42, minKb: 22, mode: 'range' },
  { id: 'sig10_20', label: '10–20 KB Signature', targetKb: 18, minKb: 11, mode: 'range' },
  { id: 'pdf200', label: 'Under 200 KB PDF', targetKb: 195, mode: 'max' },
];

const SizeOptimizerModule = ({ notify, onAddToBatch, openPreview, setGlobalLoader }) => {
  const [sourceFile, setSourceFile] = useState(null);
  const [targetValue, setTargetValue] = useState(50);
  const [targetUnit, setTargetUnit] = useState('KB');
  const [mode, setMode] = useState('max');
  const [minValueKb, setMinValueKb] = useState(20);

  const [isProcessing, setIsProcessing] = useState(false);
  const [resultFile, setResultFile] = useState(null);

  const fileInputRef = useRef(null);

  useEffect(() => {
    return () => {
      if (resultFile?.previewUrl) {
        URL.revokeObjectURL(resultFile.previewUrl);
      }
    };
  }, [resultFile]);

  const handleFileSelect = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setGlobalLoader({ active: true, percent: 35, label: 'Loading file for optimization...' });
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let dataUrl = null;
      if (file.type.startsWith('image/')) {
        dataUrl = await new Promise((res) => {
          const reader = new FileReader();
          reader.onload = () => res(reader.result);
          reader.readAsDataURL(file);
        });
      }
      setSourceFile({
        name: file.name,
        type: file.type,
        size: file.size,
        bytes,
        dataUrl,
      });
      setResultFile(null);
    } finally {
      setGlobalLoader({ active: false, percent: 100, label: '' });
    }
    e.target.value = '';
  };

  const applyPreset = (p) => {
    setTargetUnit('KB');
    setTargetValue(p.targetKb);
    setMode(p.mode);
    if (p.minKb) setMinValueKb(p.minKb);
  };

  const padBlobToMinBytes = async (blob, minBytes) => {
    if (blob.size >= minBytes) return blob;
    const origBuf = await blob.arrayBuffer();
    const combined = new Uint8Array(minBytes);
    combined.set(new Uint8Array(origBuf), 0);
    combined.fill(0x20, origBuf.byteLength);
    return new Blob([combined], { type: blob.type });
  };

  const runSizeOptimization = async () => {
    if (!sourceFile) {
      notify('Upload an image or PDF file first.', 'error');
      return;
    }
    setIsProcessing(true);
    setGlobalLoader({ active: true, percent: 10, label: 'Optimizing file size cleanly...' });
    try {
      const targetBytes =
        targetUnit === 'MB' ? targetValue * 1024 * 1024 : targetValue * 1024;
      const minBytes = mode === 'range' ? minValueKb * 1024 : 0;

      if (sourceFile.type.startsWith('image/')) {
        const img = await loadImage(sourceFile.dataUrl);
        let scale = 1.0;
        let bestBlob = null;

        for (let step = 0; step < 8; step++) {
          setGlobalLoader({
            active: true,
            percent: 15 + step * 10,
            label: `Compressing image pass ${step + 1}/8...`,
          });
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(80, Math.round(img.width * scale));
          canvas.height = Math.max(80, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

          let low = 0.12;
          let high = 0.96;
          let stepBest = null;

          for (let iter = 0; iter < 7; iter++) {
            const mid = (low + high) / 2;
            const blob = await new Promise((res) =>
              canvas.toBlob((b) => res(b), 'image/jpeg', mid)
            );
            if (blob.size <= targetBytes) {
              stepBest = blob;
              low = mid;
            } else {
              high = mid;
            }
          }

          if (stepBest) {
            bestBlob = stepBest;
            break;
          }
          scale *= 0.82;
        }

        if (!bestBlob) {
          const c = document.createElement('canvas');
          c.width = 200;
          c.height = Math.max(100, Math.round((img.height / img.width) * 200));
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          bestBlob = await new Promise((res) => c.toBlob((b) => res(b), 'image/jpeg', 0.55));
        }

        let note = 'Optimized quality & resolution to fit target size cleanly.';
        if (mode === 'range' && bestBlob.size < minBytes) {
          bestBlob = await padBlobToMinBytes(bestBlob, Math.min(targetBytes - 512, minBytes));
          note = `Padded to satisfy minimum ${minValueKb} KB portal requirement.`;
        }

        const previewUrl = URL.createObjectURL(bestBlob);
        const outName = `${sourceFile.name.replace(/\.[^.]+$/, '')}_optimized.jpg`;
        setResultFile({
          name: outName,
          blob: bestBlob,
          size: bestBlob.size,
          previewUrl,
          note,
        });
        notify('Image optimized to target size!', 'success');
      } else if (sourceFile.type === 'application/pdf') {
        const srcPdf = await pdfjsLib.getDocument({ data: sourceFile.bytes.slice() }).promise;
        const numPages = srcPdf.numPages;

        let renderScale = 1.65;
        let jpegQuality = 0.84;
        let bestPdfBlob = null;

        for (let attempt = 0; attempt < 6; attempt++) {
          setGlobalLoader({
            active: true,
            percent: 15 + attempt * 13,
            label: `Optimizing PDF pass ${attempt + 1}/6...`,
          });
          const outDoc = await PDFDocument.create();
          for (let p = 1; p <= numPages; p++) {
            const page = await srcPdf.getPage(p);
            const viewport = page.getViewport({ scale: renderScale });
            const canvas = document.createElement('canvas');
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            const ctx = canvas.getContext('2d');
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvasContext: ctx, viewport }).promise;

            const jpgUrl = canvas.toDataURL('image/jpeg', jpegQuality);
            const jpgBytes = dataURLToUint8Array(jpgUrl);
            const embedded = await outDoc.embedJpg(jpgBytes);
            const pdfPage = outDoc.addPage([viewport.width, viewport.height]);
            pdfPage.drawImage(embedded, {
              x: 0,
              y: 0,
              width: viewport.width,
              height: viewport.height,
            });
          }

          const savedBytes = await outDoc.save();
          const candidateBlob = new Blob([savedBytes], { type: 'application/pdf' });
          bestPdfBlob = candidateBlob;

          if (candidateBlob.size <= targetBytes) {
            break;
          }
          jpegQuality = Math.max(0.32, jpegQuality - 0.12);
          renderScale = Math.max(0.85, renderScale * 0.85);
        }

        let note = `Re-encoded ${numPages} PDF page(s) at high clarity.`;
        if (mode === 'range' && bestPdfBlob.size < minBytes) {
          bestPdfBlob = await padBlobToMinBytes(
            bestPdfBlob,
            Math.min(targetBytes - 512, minBytes)
          );
          note = `Padded PDF to meet minimum ${minValueKb} KB requirement.`;
        }

        const outName = `${sourceFile.name.replace(/\.pdf$/i, '')}_optimized.pdf`;
        setResultFile({
          name: outName,
          blob: bestPdfBlob,
          size: bestPdfBlob.size,
          previewUrl: null,
          note,
        });
        notify('PDF optimized to target size!', 'success');
      } else {
        notify('Unsupported file format. Upload JPG, PNG, WebP, or PDF.', 'error');
      }
    } catch (err) {
      console.error(err);
      notify('Optimization failed. Try another target size.', 'error');
    } finally {
      setIsProcessing(false);
      setGlobalLoader({ active: false, percent: 100, label: '' });
    }
  };

  const savedPercent =
    sourceFile && resultFile
      ? Math.round(((sourceFile.size - resultFile.size) / sourceFile.size) * 100)
      : 0;

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-sm">
        <h2 className="text-xl font-bold flex items-center gap-2">
          <Gauge className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
          Target KB/MB Size Reducer & Adjuster
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
          Fit images or PDFs into strict KB/MB portal limits or minimum KB thresholds while preserving sharpness.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <button
            onClick={() => fileInputRef.current?.click()}
            className="w-full py-3 px-4 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white font-semibold text-sm flex items-center justify-center gap-2 transition cursor-pointer"
          >
            <UploadCloud className="w-4 h-4" />
            {sourceFile ? 'Select Different File' : 'Upload Image or PDF'}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,application/pdf"
            onChange={handleFileSelect}
            className="hidden"
          />

          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
              Quick Portal Presets
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PORTAL_PRESETS.map((p) => (
                <button
                  key={p.id}
                  onClick={() => applyPreset(p)}
                  className="px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 text-xs font-semibold transition cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setMode('max')}
                className={`py-2 px-3 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  mode === 'max'
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                }`}
              >
                Compress ≤ Max
              </button>
              <button
                onClick={() => setMode('range')}
                className={`py-2 px-3 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  mode === 'range'
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                }`}
              >
                Min–Max Range
              </button>
            </div>

            {mode === 'range' && (
              <div>
                <label className="block text-xs font-medium mb-1">Minimum Size (KB)</label>
                <input
                  type="number"
                  min="5"
                  max="5000"
                  value={minValueKb}
                  onChange={(e) => setMinValueKb(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm font-bold"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium mb-1">Maximum Target Size</label>
              <div className="flex gap-2">
                <input
                  type="number"
                  min="5"
                  max="10000"
                  value={targetValue}
                  onChange={(e) => setTargetValue(Number(e.target.value))}
                  className="flex-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm font-bold"
                />
                <select
                  value={targetUnit}
                  onChange={(e) => setTargetUnit(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm font-bold"
                >
                  <option value="KB">KB</option>
                  <option value="MB">MB</option>
                </select>
              </div>
            </div>

            <button
              onClick={runSizeOptimization}
              disabled={!sourceFile || isProcessing}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-sm shadow-sm flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <Zap className="w-4 h-4" />
              {isProcessing ? 'Optimizing...' : 'Optimize to Target Size'}
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-center">
          {!sourceFile ? (
            <div
              onClick={() => fileInputRef.current?.click()}
              className="cursor-pointer border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-indigo-500 rounded-2xl p-12 text-center flex flex-col items-center justify-center min-h-[340px]"
            >
              <FileCog className="w-12 h-12 text-indigo-600 dark:text-indigo-400 mb-3" />
              <h3 className="text-lg font-bold mb-1">Upload an Image or PDF</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 max-w-sm">
                Iteratively adjusts compression to match portal upload limits while keeping readability high.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-col gap-3">
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div className="text-xs font-bold uppercase text-slate-400">Original</div>
                  <div className="text-sm font-bold truncate mt-1">{sourceFile.name}</div>
                  <div className="text-2xl font-extrabold mt-1">{formatBytes(sourceFile.size)}</div>
                </div>

                <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
                  <div className="text-xs font-bold uppercase text-emerald-600">Optimized</div>
                  {resultFile ? (
                    <>
                      <div className="text-sm font-bold truncate mt-1">{resultFile.name}</div>
                      <div className="flex items-baseline gap-2 mt-1">
                        <span className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-400">
                          {formatBytes(resultFile.size)}
                        </span>
                        <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-200/70 dark:bg-emerald-900 text-emerald-800 dark:text-emerald-200">
                          {savedPercent >= 0 ? `-${savedPercent}%` : `+${Math.abs(savedPercent)}%`}
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="text-sm text-slate-500 mt-3">
                      Click <strong>Optimize to Target Size</strong>
                    </div>
                  )}
                </div>
              </div>

              {resultFile && (
                <div className="space-y-4">
                  <div className="text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-3 py-2 rounded-lg">
                    {resultFile.note}
                  </div>

                  <div className="flex flex-wrap gap-2.5">
                    <button
                      onClick={() =>
                        openPreview({
                          kind: resultFile.previewUrl ? 'image' : 'pdf',
                          url: resultFile.previewUrl || URL.createObjectURL(resultFile.blob),
                          blob: resultFile.blob,
                          filename: resultFile.name,
                          subtitle: `Optimized size: ${formatBytes(resultFile.size)}`,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
                    >
                      <Eye className="w-4 h-4 text-indigo-600" />
                      Preview
                    </button>
                    <button
                      onClick={() => downloadBlob(resultFile.blob, resultFile.name)}
                      className="flex-1 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm transition cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      Download ({formatBytes(resultFile.size)})
                    </button>
                    <button
                      onClick={() => onAddToBatch(resultFile.blob, resultFile.name)}
                      className="px-4 py-3 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white font-bold text-sm flex items-center justify-center gap-2 transition cursor-pointer"
                    >
                      <PackagePlus className="w-4 h-4" />
                      + ZIP
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// MODULE 6: LAYOUT-PRESERVING WORD <-> PDF CONVERTER (WITH LIVE PREVIEW)
// ============================================================================

/**
 * Renders rich styled HTML (from Mammoth .docx conversion: tables, headings, bold/italic,
 * alignments, colors, lists, and margins) onto multi-page crisp A4 canvases and embeds them
 * into a high-resolution A4 PDF so visual formatting is preserved instead of plain B&W text.
 */
async function renderRichHtmlToA4PdfBlob(htmlContent, onProgress = null) {
  if (onProgress) onProgress(15);
  const pageWidthPx = 794; // 96 DPI A4 width (210mm)
  const pageHeightPx = 1123; // 96 DPI A4 height (297mm)
  const marginPx = 56;
  const contentHeightPerPage = pageHeightPx - marginPx * 2;

  // Build hidden styled A4 print container in DOM
  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-10000px';
  host.style.top = '0';
  host.style.width = `${pageWidthPx}px`;
  host.style.background = '#ffffff';
  host.style.color = '#111827';
  host.style.fontFamily = '"Calibri", "Segoe UI", Arial, sans-serif';
  host.style.fontSize = '14px';
  host.style.lineHeight = '1.55';
  host.style.padding = `${marginPx}px`;
  host.style.boxSizing = 'border-box';

  const styleEl = document.createElement('style');
  styleEl.textContent = `
    .doc-rich-root h1 { font-size: 24px; font-weight: 700; color: #0f172a; margin: 0 0 12px; border-bottom: 1.5px solid #e2e8f0; padding-bottom: 6px; }
    .doc-rich-root h2 { font-size: 19px; font-weight: 700; color: #1e293b; margin: 16px 0 8px; }
    .doc-rich-root h3 { font-size: 16px; font-weight: 700; color: #334155; margin: 12px 0 6px; }
    .doc-rich-root p { margin: 0 0 10px; }
    .doc-rich-root table { width: 100%; border-collapse: collapse; margin: 12px 0; }
    .doc-rich-root td, .doc-rich-root th { border: 1px solid #cbd5e1; padding: 7px 10px; text-align: left; vertical-align: top; }
    .doc-rich-root th { background: #f1f5f9; font-weight: 700; }
    .doc-rich-root ul, .doc-rich-root ol { margin: 6px 0 12px 22px; }
    .doc-rich-root li { margin-bottom: 4px; }
    .doc-rich-root img { max-width: 100%; height: auto; }
  `;

  const bodyDiv = document.createElement('div');
  bodyDiv.className = 'doc-rich-root';
  bodyDiv.innerHTML = htmlContent;

  host.appendChild(styleEl);
  host.appendChild(bodyDiv);
  document.body.appendChild(host);

  try {
    await new Promise((r) => setTimeout(r, 60));
    const totalScrollH = Math.max(pageHeightPx, host.scrollHeight);
    const numPages = Math.max(1, Math.ceil((totalScrollH - marginPx * 2) / contentHeightPerPage));

    const pdfDoc = await PDFDocument.create();
    const scaleFactor = 2; // 192 DPI crisp output

    for (let p = 0; p < numPages; p++) {
      if (onProgress) {
        onProgress(20 + Math.round(((p + 0.5) / numPages) * 70));
      }
      const sliceTop = p * contentHeightPerPage;
      const sliceH = Math.min(contentHeightPerPage, Math.max(120, totalScrollH - marginPx - sliceTop));

      // Serialize styled slice into SVG foreignObject so browser renders full CSS/tables/colors accurately
      const cloned = bodyDiv.cloneNode(true);
      cloned.style.transform = `translateY(-${sliceTop}px)`;

      const svgMarkup = `
        <svg xmlns="http://www.w3.org/2000/svg" width="${pageWidthPx * scaleFactor}" height="${pageHeightPx * scaleFactor}">
          <foreignObject x="0" y="0" width="${pageWidthPx}" height="${pageHeightPx}" transform="scale(${scaleFactor})">
            <div xmlns="http://www.w3.org/1999/xhtml" style="width:${pageWidthPx}px;height:${pageHeightPx}px;background:#ffffff;color:#111827;font-family:'Calibri','Segoe UI',Arial,sans-serif;font-size:14px;line-height:1.55;padding:${marginPx}px;box-sizing:border-box;overflow:hidden;">
              <style>${styleEl.textContent}</style>
              <div style="height:${sliceH}px;overflow:hidden;">
                ${cloned.outerHTML}
              </div>
            </div>
          </foreignObject>
        </svg>
      `;

      const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
      const svgUrl = URL.createObjectURL(svgBlob);
      const img = await loadImage(svgUrl);
      URL.revokeObjectURL(svgUrl);

      const canvas = document.createElement('canvas');
      canvas.width = pageWidthPx * scaleFactor;
      canvas.height = pageHeightPx * scaleFactor;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);

      const jpgBytes = dataURLToUint8Array(canvas.toDataURL('image/jpeg', 0.95));
      const embeddedImg = await pdfDoc.embedJpg(jpgBytes);
      const pdfPage = pdfDoc.addPage([A4_WIDTH, A4_HEIGHT]);
      pdfPage.drawImage(embeddedImg, { x: 0, y: 0, width: A4_WIDTH, height: A4_HEIGHT });
    }

    if (onProgress) onProgress(96);
    const bytes = await pdfDoc.save();
    return new Blob([bytes], { type: 'application/pdf' });
  } finally {
    document.body.removeChild(host);
  }
}

const WordPdfModule = ({ notify, onAddToBatch, openPreview, setGlobalLoader }) => {
  const [docxFile, setDocxFile] = useState(null);
  const [docxHtml, setDocxHtml] = useState('');
  const [docxOutName, setDocxOutName] = useState('Word_Converted');
  const [isConvertingDocx, setIsConvertingDocx] = useState(false);

  const [pdfFile, setPdfFile] = useState(null);
  const [extractedPages, setExtractedPages] = useState([]);
  const [pdfOutName, setPdfOutName] = useState('PDF_Preserved_Layout');
  const [isExtractingPdf, setIsExtractingPdf] = useState(false);

  const docxInputRef = useRef(null);
  const pdfInputRef = useRef(null);

  const handleDocxUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsConvertingDocx(true);
    setGlobalLoader({ active: true, percent: 25, label: 'Parsing Word formatting, tables & styles...' });
    try {
      setDocxFile(file);
      setDocxOutName(file.name.replace(/\.docx$/i, ''));
      const buf = await file.arrayBuffer();
      const mammothMod = await import('mammoth');
      const mammoth = mammothMod.default || mammothMod;
      const htmlRes = await mammoth.convertToHtml(
        { arrayBuffer: buf },
        {
          styleMap: [
            "p[style-name='Title'] => h1:fresh",
            "p[style-name='Subtitle'] => h2:fresh",
            "p[style-name='Heading 1'] => h1:fresh",
            "p[style-name='Heading 2'] => h2:fresh",
            "p[style-name='Heading 3'] => h3:fresh",
          ],
        }
      );
      setDocxHtml(htmlRes.value || '<p>(Empty document)</p>');
      notify(`Loaded "${file.name}" with full visual page layout preview!`, 'success');
    } catch (err) {
      console.error(err);
      notify('Install "mammoth" (npm install mammoth) to parse .docx files in-browser.', 'error');
    } finally {
      setIsConvertingDocx(false);
      setGlobalLoader({ active: false, percent: 100, label: '' });
      e.target.value = '';
    }
  };

  const handleDocxExport = async (mode) => {
    if (!docxHtml) return;
    setIsConvertingDocx(true);
    setGlobalLoader({ active: true, percent: 10, label: 'Converting styled Word pages to A4 PDF...' });
    try {
      const blob = await renderRichHtmlToA4PdfBlob(docxHtml, (pct) =>
        setGlobalLoader({ active: true, percent: pct, label: 'Rendering formatted A4 PDF...' })
      );
      const clean = `${(docxOutName.trim() || 'Word_Converted').replace(/\.pdf$/i, '')}.pdf`;
      if (mode === 'zip') {
        onAddToBatch(blob, clean);
      } else if (mode === 'preview') {
        openPreview({
          kind: 'pdf',
          url: URL.createObjectURL(blob),
          blob,
          filename: clean,
          subtitle: `Formatted A4 PDF from ${docxFile?.name || 'Word document'} • ${formatBytes(blob.size)}`,
        });
      } else {
        downloadBlob(blob, clean);
        notify(`Downloaded "${clean}" with preserved page styling!`, 'success');
      }
    } catch (err) {
      console.error(err);
      notify('Failed to render styled PDF from Word file.', 'error');
    } finally {
      setIsConvertingDocx(false);
      setGlobalLoader({ active: false, percent: 100, label: '' });
    }
  };

  // Layout-aware PDF to Word extraction (preserves X-indentation, alignment, font sizes, bold/italic)
  const handlePdfToDocxExtract = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsExtractingPdf(true);
    setGlobalLoader({ active: true, percent: 15, label: 'Analyzing PDF layout, indents & typography...' });
    try {
      setPdfFile(file);
      setPdfOutName(file.name.replace(/\.pdf$/i, ''));
      const buf = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
      const pagesOut = [];

      for (let p = 1; p <= pdf.numPages; p++) {
        setGlobalLoader({
          active: true,
          percent: Math.round(((p - 0.3) / pdf.numPages) * 90),
          label: `Extracting layout from page ${p} of ${pdf.numPages}...`,
        });
        const page = await pdf.getPage(p);
        const vp = page.getViewport({ scale: 1 });
        const content = await page.getTextContent();
        const styles = content.styles || {};

        // Group text items by Y coordinate into visual lines, preserving horizontal X positions
        const rawItems = content.items
          .filter((it) => 'str' in it && it.str.trim())
          .map((it) => {
            const tx = it.transform;
            const fontSize = Math.max(8, Math.round(Math.hypot(tx[2], tx[3])));
            const styleObj = styles[it.fontName] || {};
            const fontInfo = mapPdfInternalFontToCatalog(`${it.fontName || ''} ${styleObj.fontFamily || ''}`);
            return {
              str: it.str,
              x: tx[4],
              y: vp.height - tx[5],
              w: it.width || it.str.length * fontSize * 0.5,
              fontSize,
              bold: fontInfo.isBold,
              italic: fontInfo.isItalic,
            };
          })
          .sort((a, b) => (Math.abs(a.y - b.y) > 4 ? a.y - b.y : a.x - b.x));

        const lines = [];
        for (const item of rawItems) {
          const lastLine = lines[lines.length - 1];
          if (lastLine && Math.abs(lastLine.y - item.y) <= 4.5) {
            lastLine.runs.push(item);
          } else {
            lines.push({ y: item.y, minX: item.x, runs: [item] });
          }
        }

        const structuredLines = lines.map((ln) => {
          ln.runs.sort((a, b) => a.x - b.x);
          const firstX = ln.runs[0].x;
          const lastItem = ln.runs[ln.runs.length - 1];
          const lineRight = lastItem.x + lastItem.w;
          const centerOffset = Math.abs((firstX + lineRight) / 2 - vp.width / 2);

          let align = 'left';
          if (centerOffset < 28 && firstX > 85 && lineRight < vp.width - 85) {
            align = 'center';
          } else if (firstX > vp.width * 0.58) {
            align = 'right';
          }

          let combinedText = '';
          let prevEnd = null;
          for (const r of ln.runs) {
            if (prevEnd !== null) {
              const gap = r.x - prevEnd;
              if (gap > 22) combinedText += '    ';
              else if (gap > 3) combinedText += ' ';
            }
            combinedText += r.str;
            prevEnd = r.x + r.w;
          }

          return {
            text: combinedText,
            indentPt: Math.max(0, Math.round(firstX - 48)),
            align,
            fontSize: ln.runs[0].fontSize,
            bold: ln.runs.some((r) => r.bold),
            italic: ln.runs.some((r) => r.italic),
          };
        });

        pagesOut.push({
          pageNum: p,
          lines: structuredLines,
          previewText: structuredLines.map((l) => l.text).join('\n'),
        });
      }

      setExtractedPages(pagesOut);
      notify(`Extracted structured layout from ${pdf.numPages} PDF page(s).`, 'success');
    } catch (err) {
      console.error(err);
      notify('Failed to extract layout from PDF.', 'error');
    } finally {
      setIsExtractingPdf(false);
      setGlobalLoader({ active: false, percent: 100, label: '' });
      e.target.value = '';
    }
  };

  const buildLayoutPreservedDocxBlob = async () => {
    const docxMod = await import('docx');
    const { Document, Packer, Paragraph, TextRun, AlignmentType, PageBreak } = docxMod;

    const children = [];
    extractedPages.forEach((pg, pIdx) => {
      if (pIdx > 0) {
        children.push(new Paragraph({ children: [new PageBreak()] }));
      }
      if (!pg.lines.length) {
        children.push(
          new Paragraph({
            children: [new TextRun({ text: '[Scanned image page — no embedded text layer]', italics: true })],
          })
        );
        return;
      }

      for (const ln of pg.lines) {
        const alignment =
          ln.align === 'center'
            ? AlignmentType.CENTER
            : ln.align === 'right'
            ? AlignmentType.RIGHT
            : AlignmentType.LEFT;

        children.push(
          new Paragraph({
            alignment,
            indent: ln.align === 'left' && ln.indentPt > 0 ? { left: ln.indentPt * 20 } : undefined,
            spacing: { after: 100 },
            children: [
              new TextRun({
                text: ln.text,
                bold: ln.bold,
                italics: ln.italic,
                size: Math.max(18, Math.min(56, ln.fontSize * 2)), // docx uses half-points
              }),
            ],
          })
        );
      }
    });

    const doc = new Document({ sections: [{ children }] });
    return await Packer.toBlob(doc);
  };

  const downloadAsDocx = async () => {
    if (!extractedPages.length) return;
    setIsExtractingPdf(true);
    setGlobalLoader({ active: true, percent: 45, label: 'Generating layout-preserved Word (.docx)...' });
    try {
      const blob = await buildLayoutPreservedDocxBlob();
      const clean = `${(pdfOutName.trim() || 'PDF_Preserved_Layout').replace(/\.docx$/i, '')}.docx`;
      downloadBlob(blob, clean);
      notify(`Downloaded "${clean}" with preserved alignments & fonts!`, 'success');
    } catch (err) {
      console.error(err);
      notify('Install "docx" (npm install docx) to export .docx files.', 'error');
    } finally {
      setIsExtractingPdf(false);
      setGlobalLoader({ active: false, percent: 100, label: '' });
    }
  };

  // Vertical layout: Word-to-PDF stacked above PDF-to-Word
  return (
    <div className="flex flex-col gap-6">
      {/* SECTION 1: WORD (.DOCX) TO STYLED A4 PDF */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            Word (.docx) to Styled A4 PDF (Preserves Tables, Headings & Formatting)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Renders your Word document layout, headings, tables, and formatting cleanly onto A4 PDF pages with live visual preview.
          </p>
        </div>

        <button
          onClick={() => docxInputRef.current?.click()}
          className="w-full py-3 px-4 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
        >
          <Upload className="w-4 h-4" />
          {docxFile ? `Change Word File (${docxFile.name})` : 'Upload Word (.docx) File'}
        </button>
        <input
          ref={docxInputRef}
          type="file"
          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          onChange={handleDocxUpload}
          className="hidden"
        />

        {docxHtml && (
          <>
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Formatted Page Preview
            </div>
            <div className="max-h-96 overflow-y-auto p-6 rounded-xl bg-white text-slate-900 border border-slate-300 shadow-inner prose prose-sm max-w-none">
              <div dangerouslySetInnerHTML={{ __html: docxHtml }} />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={docxOutName}
                onChange={(e) => setDocxOutName(e.target.value)}
                className="flex-1 min-w-[160px] px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-semibold"
              />
              <button
                onClick={() => handleDocxExport('preview')}
                disabled={isConvertingDocx}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
              >
                <Eye className="w-4 h-4 text-indigo-600" />
                Preview PDF
              </button>
              <button
                onClick={() => handleDocxExport('download')}
                disabled={isConvertingDocx}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Save Styled PDF
              </button>
              <button
                onClick={() => handleDocxExport('zip')}
                disabled={isConvertingDocx}
                className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer"
              >
                <PackagePlus className="w-4 h-4 text-indigo-600" />
                + ZIP
              </button>
            </div>
          </>
        )}
      </div>

      {/* SECTION 2: PDF TO WORD (.DOCX) WITH LAYOUT & PREVIEW */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2">
            <FileText className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            PDF to Word (.docx) (Preserves Alignments, Indents & Font Weights)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Reconstructs page structure, centered/right alignments, indents, font sizes, and bold/italic styles into an editable .docx file.
          </p>
        </div>

        <button
          onClick={() => pdfInputRef.current?.click()}
          className="w-full py-3 px-4 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
        >
          <Upload className="w-4 h-4" />
          {pdfFile ? `Change PDF File (${pdfFile.name})` : 'Upload PDF File'}
        </button>
        <input
          ref={pdfInputRef}
          type="file"
          accept="application/pdf"
          onChange={handlePdfToDocxExtract}
          className="hidden"
        />

        {extractedPages.length > 0 && (
          <>
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Reconstructed Document Layout Preview ({extractedPages.length} pages)
            </div>
            <div className="max-h-96 overflow-y-auto p-5 rounded-xl bg-white text-slate-900 border border-slate-300 shadow-inner space-y-5">
              {extractedPages.map((pg) => (
                <div key={pg.pageNum} className="pb-4 border-b last:border-b-0 border-slate-200">
                  <div className="text-[11px] font-bold uppercase text-slate-400 mb-2">
                    Page {pg.pageNum}
                  </div>
                  {pg.lines.length === 0 ? (
                    <p className="text-xs italic text-slate-400">(No selectable text layer on this page)</p>
                  ) : (
                    <div className="space-y-1">
                      {pg.lines.map((ln, idx) => (
                        <div
                          key={idx}
                          style={{
                            textAlign: ln.align,
                            paddingLeft: ln.align === 'left' ? `${Math.min(180, ln.indentPt)}px` : undefined,
                            fontSize: `${Math.max(11, Math.min(22, ln.fontSize))}px`,
                            fontWeight: ln.bold ? 700 : 400,
                            fontStyle: ln.italic ? 'italic' : 'normal',
                          }}
                        >
                          {ln.text}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={pdfOutName}
                onChange={(e) => setPdfOutName(e.target.value)}
                className="flex-1 min-w-[160px] px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-semibold"
              />
              <button
                onClick={downloadAsDocx}
                disabled={isExtractingPdf}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Download Word (.docx)
              </button>
              <button
                onClick={async () => {
                  const blob = await buildLayoutPreservedDocxBlob();
                  const clean = `${(pdfOutName.trim() || 'PDF_Preserved_Layout').replace(/\.docx$/i, '')}.docx`;
                  onAddToBatch(blob, clean);
                }}
                disabled={isExtractingPdf}
                className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer"
              >
                <PackagePlus className="w-4 h-4 text-indigo-600" />
                + ZIP
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// MODULE 7: CUSTOMER BATCH ZIP PACKAGER
// ============================================================================

const BatchZipModule = ({ files, setFiles, notify, setGlobalLoader }) => {
  const [zipName, setZipName] = useState('Cafe_Customer_Bundle');
  const [isZipping, setIsZipping] = useState(false);
  const inputRef = useRef(null);

  const addPickedFiles = (e) => {
    const picked = Array.from(e.target.files || []);
    if (!picked.length) return;
    const mapped = picked.map((f) => ({
      id: `zip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: f.name,
      blob: f,
      size: f.size,
    }));
    setFiles((prev) => [...prev, ...mapped]);
    e.target.value = '';
  };

  const createZip = async () => {
    if (!files.length) return;
    setIsZipping(true);
    setGlobalLoader({ active: true, percent: 25, label: 'Packaging files into ZIP archive...' });
    try {
      const zip = new JSZip();
      for (let i = 0; i < files.length; i++) {
        setGlobalLoader({
          active: true,
          percent: 25 + Math.round(((i + 0.5) / files.length) * 65),
          label: `Adding ${files[i].name}...`,
        });
        const buf = await files[i].blob.arrayBuffer();
        zip.file(files[i].name, buf);
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      const clean = `${(zipName.trim() || 'Bundle').replace(/\.zip$/i, '')}.zip`;
      downloadBlob(blob, clean);
      notify(`Bundled ${files.length} files into "${clean}"!`, 'success');
    } catch (err) {
      notify('Failed to create ZIP archive.', 'error');
    } finally {
      setIsZipping(false);
      setGlobalLoader({ active: false, percent: 100, label: '' });
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Archive className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            Customer Batch ZIP Packager
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Bundle outputs from any tool or add local files into one ZIP archive.
          </p>
        </div>

        <button
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-bold cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          Add Local Files
        </button>
        <input ref={inputRef} type="file" multiple onChange={addPickedFiles} className="hidden" />
      </div>

      {files.length === 0 ? (
        <div
          onClick={() => inputRef.current?.click()}
          className="cursor-pointer border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-indigo-500 rounded-2xl p-12 text-center"
        >
          <FolderArchive className="w-10 h-10 text-indigo-600 dark:text-indigo-400 mx-auto mb-2" />
          <div className="text-sm font-bold">
            Click to select files or use &ldquo;+ ZIP&rdquo; in any tool tab
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {files.map((f) => (
              <div
                key={f.id}
                className="flex items-center justify-between px-4 py-2.5 text-sm bg-slate-50/60 dark:bg-slate-800/30"
              >
                <span className="font-medium truncate">{f.name}</span>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-xs text-slate-500">{formatBytes(f.size)}</span>
                  <button
                    onClick={() => setFiles((prev) => prev.filter((item) => item.id !== f.id))}
                    className="text-rose-600 hover:underline text-xs font-semibold cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <div className="flex items-center bg-slate-100 dark:bg-slate-800 rounded-xl px-3 py-2 border border-slate-300 dark:border-slate-700">
              <input
                type="text"
                value={zipName}
                onChange={(e) => setZipName(e.target.value)}
                className="bg-transparent text-sm font-medium focus:outline-none w-44"
              />
              <span className="text-xs font-bold text-slate-500">.zip</span>
            </div>
            <button
              onClick={createZip}
              disabled={isZipping}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold cursor-pointer"
            >
              <Download className="w-4 h-4" />
              {isZipping ? 'Creating ZIP...' : `Download ZIP (${files.length} files)`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// MAIN APPLICATION SHELL
// ============================================================================

const NAV_ITEMS = [
  { id: 'scanner', label: 'Smart Scanner', Icon: ScanLine, badge: 'Red Frame' },
  { id: 'editor', label: 'Sejda PDF Edit', Icon: FilePenLine, badge: 'Auto-Form' },
  { id: 'merge', label: 'Merge & A4', Icon: Merge, badge: 'Vertical' },
  { id: 'passport', label: 'Passport & BG', Icon: UserSquare2, badge: 'Auto-Crop' },
  { id: 'optimizer', label: 'KB Size', Icon: Gauge },
  { id: 'wordpdf', label: 'Word ↔ PDF', Icon: FileSpreadsheet },
  { id: 'zip', label: 'Batch ZIP', Icon: Archive },
];

export default function App() {
  const [activeTab, setActiveTab] = useState('editor');
  const [darkMode, setDarkMode] = useState(() => {
    try {
      const saved = localStorage.getItem('docucafe_theme');
      if (saved) return saved === 'dark';
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch {
      return false;
    }
  });
  const [sessionKey, setSessionKey] = useState(0);
  const [toasts, setToasts] = useState([]);
  const [batchFiles, setBatchFiles] = useState([]);
  const [previewModal, setPreviewModal] = useState(null);
  const [globalLoader, setGlobalLoader] = useState({
    active: false,
    percent: 0,
    label: '',
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('docucafe_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  const notify = useCallback((message, type = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const handleAddToBatch = useCallback(
    (blob, name) => {
      setBatchFiles((prev) => [
        ...prev,
        {
          id: `zip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name,
          blob,
          size: blob.size,
        },
      ]);
      notify(`Added "${name}" to Batch ZIP queue!`, 'success');
    },
    [notify]
  );

  const openPreview = useCallback((payload) => {
    setPreviewModal(payload);
  }, []);

  const closePreview = useCallback(() => {
    setPreviewModal((prev) => {
      if (prev?.url?.startsWith('blob:')) {
        setTimeout(() => URL.revokeObjectURL(prev.url), 1000);
      }
      return null;
    });
  }, []);

  const clearAllSessionData = () => {
    setSessionKey((k) => k + 1);
    setBatchFiles([]);
    notify('All session files & workspace memory wiped for privacy.', 'success');
  };

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-b from-slate-50 via-white to-slate-100 text-slate-900 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900 dark:text-slate-100 transition-colors duration-200">
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600 text-white flex items-center justify-center shadow-sm shrink-0">
              <Printer className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="font-extrabold text-base tracking-tight leading-none flex items-center gap-1.5">
                DocuCafe <span className="text-indigo-600 dark:text-indigo-400">Pro</span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">
                Designed by <span className="font-semibold text-slate-700 dark:text-slate-200">Prem Kumar</span> • Client-Side Suite
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={clearAllSessionData}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-100 border border-rose-200 dark:border-rose-900 text-xs font-bold transition cursor-pointer"
              title="Wipe all loaded files from browser memory"
            >
              <ShieldOff className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Clear</span>
            </button>

            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-xs font-bold transition cursor-pointer"
              title={darkMode ? 'Switch to Day Mode' : 'Switch to Night Mode'}
              aria-label="Toggle Day/Night Mode"
            >
              {darkMode ? (
                <>
                  <Sun className="w-4 h-4 text-amber-400" />
                  <span className="hidden md:inline">Day</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 text-indigo-600" />
                  <span className="hidden md:inline">Night</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="max-w-7xl mx-auto px-3 sm:px-6 overflow-x-auto border-t border-slate-100 dark:border-slate-800/80">
          <nav className="flex items-center gap-1.5 py-2">
            {NAV_ITEMS.map(({ id, label, Icon, badge }) => {
              const active = activeTab === id;
              const countBadge = id === 'zip' && batchFiles.length > 0 ? `${batchFiles.length}` : badge;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`inline-flex items-center gap-1.5 sm:gap-2 px-3 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition cursor-pointer ${
                    active
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{label}</span>
                  {countBadge && (
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded-md font-extrabold ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {countBadge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main key={sessionKey} className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-5 sm:py-6">
        {activeTab === 'scanner' && (
          <ScannerModule
            notify={notify}
            onAddToBatch={handleAddToBatch}
            openPreview={openPreview}
            setGlobalLoader={setGlobalLoader}
          />
        )}
        {activeTab === 'editor' && (
          <PDFEditorModule
            notify={notify}
            onAddToBatch={handleAddToBatch}
            openPreview={openPreview}
            setGlobalLoader={setGlobalLoader}
          />
        )}
        {activeTab === 'merge' && (
          <MergeSplitModule
            notify={notify}
            onAddToBatch={handleAddToBatch}
            openPreview={openPreview}
            setGlobalLoader={setGlobalLoader}
          />
        )}
        {activeTab === 'passport' && (
          <PassportMakerModule
            notify={notify}
            onAddToBatch={handleAddToBatch}
            openPreview={openPreview}
            setGlobalLoader={setGlobalLoader}
          />
        )}
        {activeTab === 'optimizer' && (
          <SizeOptimizerModule
            notify={notify}
            onAddToBatch={handleAddToBatch}
            openPreview={openPreview}
            setGlobalLoader={setGlobalLoader}
          />
        )}
        {activeTab === 'wordpdf' && (
          <WordPdfModule
            notify={notify}
            onAddToBatch={handleAddToBatch}
            openPreview={openPreview}
            setGlobalLoader={setGlobalLoader}
          />
        )}
        {activeTab === 'zip' && (
          <BatchZipModule
            files={batchFiles}
            setFiles={setBatchFiles}
            notify={notify}
            setGlobalLoader={setGlobalLoader}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 py-4 px-4 sm:px-6 text-center text-xs text-slate-600 dark:text-slate-400">
        DocuCafe Pro — Designed by <strong className="text-slate-900 dark:text-slate-100">Prem Kumar</strong>. Runs locally in your browser with zero server uploads.
      </footer>

      <CircularProgressOverlay
        active={globalLoader.active}
        percent={globalLoader.percent}
        label={globalLoader.label}
      />

      <PreviewModal
        preview={previewModal}
        onClose={closePreview}
        onConfirmDownload={(blob, filename) => {
          downloadBlob(blob, filename);
          notify(`Downloaded "${filename}"!`, 'success');
        }}
      />

      <ToastContainer toasts={toasts} removeToast={removeToast} />
    </div>
  );
}