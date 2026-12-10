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
  Loader2,
  Folders,
  ArrowLeft,
  ArrowRight,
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
  Crop,
  Maximize2,
  Check,
  Circle,
  Eye,
  FileSpreadsheet,
  Palette,
  Pipette,
  Move,
  GripVertical,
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

// Convert sRGB (0..255) to CIE L*a*b* for human-perceptual color distance (separates hair from white walls cleanly)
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

function getStandardFontKey(fontFamily, bold) {
  if (fontFamily === 'serif') {
    return bold ? StandardFonts.TimesRomanBold : StandardFonts.TimesRoman;
  }
  if (fontFamily === 'mono') {
    return bold ? StandardFonts.CourierBold : StandardFonts.Courier;
  }
  return bold ? StandardFonts.HelveticaBold : StandardFonts.Helvetica;
}

function getCanvasFontString(fontFamily, bold, pxSize) {
  const weight = bold ? 'bold ' : '';
  if (fontFamily === 'serif') return `${weight}${pxSize}px Georgia, "Times New Roman", serif`;
  if (fontFamily === 'mono') return `${weight}${pxSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  return `${weight}${pxSize}px Inter, system-ui, -apple-system, sans-serif`;
}

// ============================================================================
// AUTO BACKGROUND COLOR DETECTOR & HAIR-SAFE ALPHA MATTING ENGINE
// ============================================================================

/**
 * Automatically detects the dominant background color by sampling border strips
 * (top, left, right edges where background lives) and finding the densest color cluster.
 */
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

  // Sample top border and upper-left / upper-right vertical borders (avoids shoulders at bottom)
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

  // Bucket colors in 16-step quantized space to find dominant wall/backdrop cluster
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

/**
 * Generates a transparent PNG cutout of the foreground subject using:
 * 1. Perceptual CIELAB color distance from the auto-detected / sampled background color
 * 2. Edge-connected flood fill so white eyes, teeth, or white shirts inside the person aren't erased
 * 3. Hair-edge color decontamination (removes white halo fringes along semi-transparent hair strands)
 */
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
    // Slightly weight chroma (da, db) higher than luminance so dark hair shadows on bright walls separate cleanly
    distMap[p] = Math.sqrt(dL * dL * 0.72 + da * da * 1.25 + db * db * 1.25);
  }

  // Determine which background pixels connect to image borders (protects eyes, teeth, white collar)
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

  // Dilate connectedBg by 3px so fine flyaway hair gaps between strands are included in feather band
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
      // Interior subject pixel: keep 100% opaque
      px[i + 3] = 255;
      continue;
    }

    const d = distMap[p];
    let alpha = 1;
    if (d <= maxDist) {
      alpha = 0;
    } else if (d < maxDist + band) {
      const t = (d - maxDist) / band;
      // Smoothstep curve eliminates harsh jagged hair edges
      alpha = t * t * (3 - 2 * t);
    }

    if (alpha <= 0.01) {
      px[i + 3] = 0;
    } else if (alpha < 0.99 && defringeStrength > 0) {
      // Unmix key background color from semi-transparent hair strands to kill white halos!
      // Formula: C_observed = alpha * C_true_hair + (1 - alpha) * C_bg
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

/**
 * Composites the transparent cutout onto either a solid RGB color or a custom background image
 * with interactive drag position (fgOffsetX, fgOffsetY) and scale (fgScale).
 */
async function compositeCutoutOnBackground({
  cutoutPngUrl,
  bgMode = 'color', // 'color' | 'image' | 'transparent'
  bgColorHex = '#1d4ed8',
  bgImageDataUrl = null,
  fgScale = 1,
  fgOffsetX = 0, // -0.5 .. +0.5
  fgOffsetY = 0, // -0.5 .. +0.5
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
  // If bgMode === 'transparent', canvas stays transparent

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

// ============================================================================
// AUTO PAGE BOUNDARY DETECTION & HIGH-CLARITY DOCUMENT PROCESSING
// ============================================================================

async function detectDocumentBounds(srcDataUrl) {
  const img = await loadImage(srcDataUrl);
  const sampleW = 360;
  const sampleH = Math.max(200, Math.round((img.height / img.width) * sampleW));
  const canvas = document.createElement('canvas');
  canvas.width = sampleW;
  canvas.height = sampleH;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, sampleW, sampleH);

  const { data } = ctx.getImageData(0, 0, sampleW, sampleH);
  const brightMask = new Uint8Array(sampleW * sampleH);
  let brightCount = 0;

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    if (lum > 145) {
      brightMask[p] = 1;
      brightCount++;
    }
  }

  const totalPixels = sampleW * sampleH;
  if (brightCount < totalPixels * 0.08 || brightCount > totalPixels * 0.96) {
    return { x: 0.03, y: 0.03, w: 0.94, h: 0.94 };
  }

  const rowCounts = new Int32Array(sampleH);
  const colCounts = new Int32Array(sampleW);

  for (let y = 0; y < sampleH; y++) {
    let rSum = 0;
    for (let x = 0; x < sampleW; x++) {
      if (brightMask[y * sampleW + x]) {
        rSum++;
        colCounts[x]++;
      }
    }
    rowCounts[y] = rSum;
  }

  const rowThresh = Math.max(12, Math.floor(sampleW * 0.15));
  const colThresh = Math.max(12, Math.floor(sampleH * 0.15));

  let top = 0;
  let bottom = sampleH - 1;
  let left = 0;
  let right = sampleW - 1;

  while (top < sampleH && rowCounts[top] < rowThresh) top++;
  while (bottom > top && rowCounts[bottom] < rowThresh) bottom--;
  while (left < sampleW && colCounts[left] < colThresh) left++;
  while (right > left && colCounts[right] < colThresh) right--;

  const padX = Math.max(2, Math.round((right - left) * 0.012));
  const padY = Math.max(2, Math.round((bottom - top) * 0.012));

  left = Math.max(0, left - padX);
  right = Math.min(sampleW - 1, right + padX);
  top = Math.max(0, top - padY);
  bottom = Math.min(sampleH - 1, bottom + padY);

  const wNorm = (right - left) / sampleW;
  const hNorm = (bottom - top) / sampleH;

  if (wNorm < 0.25 || hNorm < 0.25) {
    return { x: 0.03, y: 0.03, w: 0.94, h: 0.94 };
  }

  return {
    x: +(left / sampleW).toFixed(3),
    y: +(top / sampleH).toFixed(3),
    w: +wNorm.toFixed(3),
    h: +hNorm.toFixed(3),
  };
}

async function processDocumentImage(srcDataUrl, options = {}) {
  const {
    filter = 'color_vivid',
    brightness = 4,
    contrast = 10,
    rotation = 0,
    autoCrop = true,
    cropBox = { x: 0.03, y: 0.03, w: 0.94, h: 0.94 },
  } = options;

  const img = await loadImage(srcDataUrl);
  const workCanvas = document.createElement('canvas');
  const workCtx = workCanvas.getContext('2d');

  if (autoCrop && cropBox && cropBox.w > 0.1 && cropBox.h > 0.1) {
    const sx = Math.max(0, Math.round(cropBox.x * img.width));
    const sy = Math.max(0, Math.round(cropBox.y * img.height));
    const sw = Math.max(40, Math.min(img.width - sx, Math.round(cropBox.w * img.width)));
    const sh = Math.max(40, Math.min(img.height - sy, Math.round(cropBox.h * img.height)));
    workCanvas.width = sw;
    workCanvas.height = sh;
    workCtx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  } else {
    workCanvas.width = img.width;
    workCanvas.height = img.height;
    workCtx.drawImage(img, 0, 0);
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const rad = (rotation * Math.PI) / 180;
  const isSwapped = rotation === 90 || rotation === 270;
  canvas.width = isSwapped ? workCanvas.height : workCanvas.width;
  canvas.height = isSwapped ? workCanvas.width : workCanvas.height;

  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(rad);
  ctx.drawImage(workCanvas, -workCanvas.width / 2, -workCanvas.height / 2);
  ctx.restore();

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imageData.data;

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

  for (let i = 0; i < data.length; i += 4) {
    let r = factor * (data[i] - 128) + 128 + effBrightness * 2.55;
    let g = factor * (data[i + 1] - 128) + 128 + effBrightness * 2.55;
    let b = factor * (data[i + 2] - 128) + 128 + effBrightness * 2.55;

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

    data[i] = Math.max(0, Math.min(255, r));
    data[i + 1] = Math.max(0, Math.min(255, g));
    data[i + 2] = Math.max(0, Math.min(255, b));
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/jpeg', 0.95);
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
// TOAST NOTIFICATION & PREVIEW MODAL COMPONENTS
// ============================================================================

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

        <div className="flex-1 overflow-auto p-4 bg-slate-100 dark:bg-slate-950 flex items-center justify-center min-h-[320px]">
          {preview.kind === 'pdf' ? (
            <iframe
              src={preview.url}
              title="PDF Preview"
              className="w-full h-[60vh] rounded-xl border border-slate-300 dark:border-slate-800 bg-white"
            />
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
// MODULE 1: MULTI-PAGE CAMERA SCANNER (COLOR-FIRST + DRAG ORDERING)
// ============================================================================

const ScannerModule = ({ notify, onAddToBatch, openPreview }) => {
  const [pages, setPages] = useState([]);
  const [activePageId, setActivePageId] = useState(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [facingMode, setFacingMode] = useState('environment');
  const [autoCropEnabled, setAutoCropEnabled] = useState(true);
  const [a4Format, setA4Format] = useState(true);
  const [pdfFilename, setPdfFilename] = useState('Scanned_Document');
  const [isExporting, setIsExporting] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [dragIdx, setDragIdx] = useState(null);

  const videoRef = useRef(null);
  const streamRef = useRef(null);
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
        }, 50);
      } catch (err) {
        notify('Camera permission denied or unavailable. Upload photos directly instead.', 'error');
      }
    },
    [facingMode, notify, stopCamera]
  );

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  const toggleFacingMode = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    if (cameraActive) startCamera(next);
  };

  const addNewPageFromDataUrl = async (rawUrl) => {
    setIsProcessing(true);
    try {
      const detectedBox = await detectDocumentBounds(rawUrl);
      const defaultOpts = {
        filter: 'color_vivid',
        brightness: 4,
        contrast: 10,
        rotation: 0,
        autoCrop: autoCropEnabled,
        cropBox: detectedBox,
      };
      const processedUrl = await processDocumentImage(rawUrl, defaultOpts);
      const id = `scan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const newPage = {
        id,
        rawUrl,
        processedUrl,
        ...defaultOpts,
      };
      setPages((prev) => [...prev, newPage]);
      setActivePageId(id);
      notify('Page scanned in full color with auto page crop!', 'success');
    } catch (e) {
      notify('Failed to process scanned image.', 'error');
    } finally {
      setIsProcessing(false);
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
    addNewPageFromDataUrl(dataUrl);
  };

  const handleFileUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue;
      const reader = new FileReader();
      const dataUrl = await new Promise((res) => {
        reader.onload = () => res(reader.result);
        reader.readAsDataURL(file);
      });
      await addNewPageFromDataUrl(dataUrl);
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
      autoCrop: patch.autoCrop !== undefined ? patch.autoCrop : activePage.autoCrop,
      cropBox: patch.cropBox !== undefined ? patch.cropBox : activePage.cropBox,
    };
    setIsProcessing(true);
    try {
      const processedUrl = await processDocumentImage(activePage.rawUrl, updatedOpts);
      setPages((prev) =>
        prev.map((p) => (p.id === activePage.id ? { ...p, ...updatedOpts, processedUrl } : p))
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const reDetectCropOnActive = async () => {
    if (!activePage) return;
    const box = await detectDocumentBounds(activePage.rawUrl);
    await updateActivePageSettings({ autoCrop: true, cropBox: box });
    notify('Re-detected full page boundaries.', 'info');
  };

  const applyFilterToAll = async () => {
    if (!activePage || pages.length <= 1) return;
    setIsProcessing(true);
    try {
      const updated = await Promise.all(
        pages.map(async (p) => {
          const opts = {
            filter: activePage.filter,
            brightness: activePage.brightness,
            contrast: activePage.contrast,
            rotation: p.rotation,
            autoCrop: activePage.autoCrop,
            cropBox: p.cropBox,
          };
          const processedUrl = await processDocumentImage(p.rawUrl, opts);
          return { ...p, ...opts, processedUrl };
        })
      );
      setPages(updated);
      notify('Applied settings to all scanned pages!', 'success');
    } finally {
      setIsProcessing(false);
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
    for (const page of pages) {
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
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <ScanLine className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            Color Document Scanner & Auto-Crop
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Defaults to full-color scanning with automatic page-edge crop, drag-and-drop ordering, and A4 PDF output.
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-4">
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
                    Capture Page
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
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-xs font-bold text-indigo-700 dark:text-indigo-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoCropEnabled}
                  onChange={(e) => {
                    const val = e.target.checked;
                    setAutoCropEnabled(val);
                    if (activePage) updateActivePageSettings({ autoCrop: val });
                  }}
                  className="rounded accent-indigo-600"
                />
                <Crop className="w-3.5 h-3.5" />
                Auto Crop Page
              </label>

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
            <div className="relative rounded-2xl overflow-hidden bg-slate-950 border-2 border-emerald-500/70 shadow-xl aspect-video flex items-center justify-center">
              <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-contain" />
              {autoCropEnabled && (
                <div className="absolute inset-8 sm:inset-12 border-2 border-dashed border-emerald-400 rounded-xl pointer-events-none flex flex-col justify-between p-2">
                  <div className="flex justify-between">
                    <span className="w-4 h-4 border-t-4 border-l-4 border-emerald-400" />
                    <span className="w-4 h-4 border-t-4 border-r-4 border-emerald-400" />
                  </div>
                  <div className="text-center">
                    <span className="bg-slate-950/80 text-emerald-300 text-xs font-semibold px-3 py-1 rounded-full border border-emerald-500/40">
                      Auto Page Framing Active — Position full page inside frame
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="w-4 h-4 border-b-4 border-l-4 border-emerald-400" />
                    <span className="w-4 h-4 border-b-4 border-r-4 border-emerald-400" />
                  </div>
                </div>
              )}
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
                    onClick={reDetectCropOnActive}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold hover:bg-emerald-100 cursor-pointer"
                  >
                    <Crop className="w-3.5 h-3.5" />
                    Auto-Crop
                  </button>
                  <button
                    onClick={() =>
                      updateActivePageSettings({
                        autoCrop: false,
                        cropBox: { x: 0, y: 0, w: 1, h: 1 },
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold hover:bg-slate-200 cursor-pointer"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    Full Frame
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

              <div className="relative bg-slate-100 dark:bg-slate-950 rounded-xl p-4 flex items-center justify-center min-h-[380px] max-h-[560px] overflow-auto border border-slate-200 dark:border-slate-800">
                {isProcessing && (
                  <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center z-10 rounded-xl">
                    <span className="bg-slate-900 text-white text-xs font-semibold px-3 py-1.5 rounded-full">
                      Processing high-res page...
                    </span>
                  </div>
                )}
                <img
                  src={activePage.processedUrl}
                  alt="Scanned Page Preview"
                  className="max-h-[500px] w-auto object-contain rounded shadow-md border border-slate-200 dark:border-slate-800"
                />
              </div>
            </div>
          ) : (
            <div
              onClick={() => fileInputRef.current?.click()}
              className="cursor-pointer bg-white dark:bg-slate-900 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-indigo-500 p-12 text-center transition flex flex-col items-center justify-center min-h-[360px] shadow-sm"
            >
              <div className="w-16 h-16 rounded-2xl bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mb-4">
                <Scan className="w-8 h-8" />
              </div>
              <h3 className="text-lg font-bold mb-1">Start Color Page Scanning</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mb-5">
                Open your camera or upload photos. Pages are auto-cropped, kept crisp in full color by default, and drag-ordered.
              </p>
            </div>
          )}
        </div>

        {/* Drag-and-Drop Scroll-Ordered Pages Queue */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm flex flex-col max-h-[700px]">
          <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-200 dark:border-slate-800">
            <h3 className="font-bold text-sm flex items-center gap-2">
              <Layers className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              Drag / Scroll Order ({pages.length})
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
            <div className="flex-1 flex flex-col items-center justify-center text-center py-12 text-slate-500">
              <Files className="w-10 h-10 mb-2 opacity-40" />
              <p className="text-xs">No pages scanned yet.</p>
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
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
                  className={`group flex items-center gap-2.5 p-2.5 rounded-xl border cursor-grab active:cursor-grabbing transition ${
                    p.id === activePageId
                      ? 'border-indigo-500 bg-indigo-50/60 dark:bg-indigo-950/30'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <GripVertical className="w-4 h-4 text-slate-400 shrink-0" />
                  <img
                    src={p.processedUrl}
                    alt={`Page ${idx + 1}`}
                    className="w-14 h-16 object-cover rounded-lg border border-slate-200 dark:border-slate-700 bg-white shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold">Page {idx + 1}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {p.autoCrop ? 'Auto-Cropped' : 'Full'} • {p.filter.replace('_', ' ')} • {p.rotation}°
                    </div>
                  </div>
                  <div className="flex flex-col gap-1" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => movePage(idx, -1)}
                      disabled={idx === 0}
                      className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30 cursor-pointer"
                      title="Move Up"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => movePage(idx, 1)}
                      disabled={idx === pages.length - 1}
                      className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30 cursor-pointer"
                      title="Move Down"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      deletePage(p.id);
                    }}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                    title="Delete Page"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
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
// MODULE 2: ONLINE PDF EDITOR (FONTS, TICK/BOX STAMPS & PREVIEW)
// ============================================================================

const PDFEditorModule = ({ notify, onAddToBatch, openPreview }) => {
  const [pdfBytes, setPdfBytes] = useState(null);
  const [pdfDocProxy, setPdfDocProxy] = useState(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [scale, setScale] = useState(1.25);
  const [fileName, setFileName] = useState('Edited_Document');

  const [tool, setTool] = useState('text');
  const [fontFamily, setFontFamily] = useState('sans');
  const [toolColor, setToolColor] = useState('#1e293b');
  const [fontSize, setFontSize] = useState(16);
  const [isBold, setIsBold] = useState(false);
  const [strokeWidth, setStrokeWidth] = useState(3);

  const [annotations, setAnnotations] = useState({});
  const [selectedAnnId, setSelectedAnnId] = useState(null);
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
  const [canvasDims, setCanvasDims] = useState({ width: 600, height: 800 });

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
    try {
      const buffer = await file.arrayBuffer();
      const uint8 = new Uint8Array(buffer);
      setPdfBytes(uint8);
      setFileName(`${file.name.replace(/\.pdf$/i, '')}_edited`);

      const loadingTask = pdfjsLib.getDocument({ data: uint8.slice() });
      const doc = await loadingTask.promise;
      setPdfDocProxy(doc);
      setNumPages(doc.numPages);
      setCurrentPage(1);
      setAnnotations({});
      setSelectedAnnId(null);
      notify(`Loaded "${file.name}" (${doc.numPages} pages)`, 'success');
    } catch (err) {
      console.error(err);
      notify('Failed to load PDF file.', 'error');
    }
    e.target.value = '';
  };

  useEffect(() => {
    let cancelled = false;
    async function renderPage() {
      if (!pdfDocProxy || !pdfCanvasRef.current) return;
      const page = await pdfDocProxy.getPage(currentPage);
      if (cancelled) return;

      const viewport = page.getViewport({ scale });
      const canvas = pdfCanvasRef.current;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      setCanvasDims({ width: viewport.width, height: viewport.height });

      await page.render({ canvasContext: ctx, viewport }).promise;
    }
    renderPage();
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
        } else if (item.type === 'stamp') {
          const px = item.x * W;
          const py = item.y * H;
          const sz = (item.size || 20) * scale;
          ctx.strokeStyle = item.color || '#1e293b';
          ctx.fillStyle = item.color || '#1e293b';
          ctx.lineWidth = Math.max(2, sz * 0.12);
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';

          if (item.kind === 'tick') {
            ctx.beginPath();
            ctx.moveTo(px, py + sz * 0.55);
            ctx.lineTo(px + sz * 0.35, py + sz * 0.9);
            ctx.lineTo(px + sz, py + sz * 0.15);
            ctx.stroke();
          } else if (item.kind === 'cross') {
            ctx.beginPath();
            ctx.moveTo(px + sz * 0.15, py + sz * 0.15);
            ctx.lineTo(px + sz * 0.85, py + sz * 0.85);
            ctx.moveTo(px + sz * 0.85, py + sz * 0.15);
            ctx.lineTo(px + sz * 0.15, py + sz * 0.85);
            ctx.stroke();
          } else if (item.kind === 'checkbox') {
            ctx.strokeRect(px + sz * 0.1, py + sz * 0.1, sz * 0.8, sz * 0.8);
            ctx.beginPath();
            ctx.moveTo(px + sz * 0.25, py + sz * 0.52);
            ctx.lineTo(px + sz * 0.45, py + sz * 0.72);
            ctx.lineTo(px + sz * 0.78, py + sz * 0.28);
            ctx.stroke();
          } else if (item.kind === 'circle') {
            ctx.beginPath();
            ctx.arc(px + sz * 0.5, py + sz * 0.5, sz * 0.42, 0, Math.PI * 2);
            ctx.stroke();
          }

          if (item.id === selectedAnnId) {
            ctx.strokeStyle = '#4f46e5';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([4, 4]);
            ctx.strokeRect(px - 3, py - 3, sz + 6, sz + 6);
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
          const pxSize = item.fontSize * scale;
          ctx.font = getCanvasFontString(item.fontFamily || 'sans', item.bold, pxSize);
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
    [annotations, currentPage, scale, selectedAnnId]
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
      } else if (it.type === 'stamp') {
        if (nx >= it.x - 0.02 && nx <= it.x + 0.08 && ny >= it.y - 0.02 && ny <= it.y + 0.08) return it;
      } else if (it.type === 'text') {
        if (nx >= it.x - 0.02 && nx <= it.x + 0.35 && ny >= it.y - 0.02 && ny <= it.y + 0.09) return it;
      }
    }
    return null;
  };

  const handlePointerDown = (e) => {
    if (!pdfDocProxy) return;
    const { x, y } = getNormCoords(e);

    if (tool === 'select') {
      const hit = findHitAnnotation(x, y);
      setSelectedAnnId(hit ? hit.id : null);
      if (hit) {
        interactionRef.current = {
          mode: 'dragging',
          startX: x,
          startY: y,
          currentItem: hit,
          dragOffsetX: x - hit.x,
          dragOffsetY: y - hit.y,
        };
      }
      return;
    }

    if (tool === 'text') {
      const id = `ann_${Date.now()}`;
      const newText = {
        id,
        type: 'text',
        x,
        y,
        text: 'Type text here',
        fontSize,
        fontFamily,
        color: toolColor,
        bold: isBold,
      };
      setAnnotations((prev) => ({
        ...prev,
        [currentPage]: [...(prev[currentPage] || []), newText],
      }));
      setSelectedAnnId(id);
      setTool('select');
      return;
    }

    if (['tick', 'cross', 'checkbox', 'circle'].includes(tool)) {
      const id = `ann_${Date.now()}`;
      const newStamp = {
        id,
        type: 'stamp',
        kind: tool,
        x,
        y,
        size: Math.max(16, fontSize + 4),
        color: toolColor,
      };
      setAnnotations((prev) => ({
        ...prev,
        [currentPage]: [...(prev[currentPage] || []), newStamp],
      }));
      setSelectedAnnId(id);
      setTool('select');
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
    if (!state.mode) return;
    const { x, y } = getNormCoords(e);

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
    setTool('select');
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
        } else if (item.type === 'stamp') {
          const { r, g, b } = hexToRgbNorm(item.color || '#1e293b');
          const c = rgb(r, g, b);
          const sz = item.size || 20;
          const x0 = item.x * pW;
          const yTop = pH - item.y * pH;

          if (item.kind === 'tick') {
            page.drawLine({
              start: { x: x0, y: yTop - sz * 0.55 },
              end: { x: x0 + sz * 0.35, y: yTop - sz * 0.9 },
              thickness: 2.2,
              color: c,
            });
            page.drawLine({
              start: { x: x0 + sz * 0.35, y: yTop - sz * 0.9 },
              end: { x: x0 + sz, y: yTop - sz * 0.15 },
              thickness: 2.2,
              color: c,
            });
          } else if (item.kind === 'cross') {
            page.drawLine({
              start: { x: x0 + sz * 0.15, y: yTop - sz * 0.15 },
              end: { x: x0 + sz * 0.85, y: yTop - sz * 0.85 },
              thickness: 2.2,
              color: c,
            });
            page.drawLine({
              start: { x: x0 + sz * 0.85, y: yTop - sz * 0.15 },
              end: { x: x0 + sz * 0.15, y: yTop - sz * 0.85 },
              thickness: 2.2,
              color: c,
            });
          } else if (item.kind === 'checkbox') {
            page.drawRectangle({
              x: x0 + sz * 0.1,
              y: yTop - sz * 0.9,
              width: sz * 0.8,
              height: sz * 0.8,
              borderColor: c,
              borderWidth: 1.8,
            });
            page.drawLine({
              start: { x: x0 + sz * 0.25, y: yTop - sz * 0.52 },
              end: { x: x0 + sz * 0.45, y: yTop - sz * 0.72 },
              thickness: 2,
              color: c,
            });
            page.drawLine({
              start: { x: x0 + sz * 0.45, y: yTop - sz * 0.72 },
              end: { x: x0 + sz * 0.78, y: yTop - sz * 0.28 },
              thickness: 2,
              color: c,
            });
          } else if (item.kind === 'circle') {
            page.drawCircle({
              x: x0 + sz * 0.5,
              y: yTop - sz * 0.5,
              size: sz * 0.42,
              borderColor: c,
              borderWidth: 1.8,
            });
          }
        } else if (item.type === 'text') {
          const fontRef = await pdfDoc.embedFont(
            getStandardFontKey(item.fontFamily || 'sans', item.bold)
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
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <FilePenLine className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            Online PDF Editor
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Type in multiple fonts, place ticks/checkboxes/circles in form boxes, sign, preview, and download.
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
          <h3 className="text-lg font-bold mb-1">Select a PDF File to Edit</h3>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md">
            Fill forms with ticks, checkboxes, circles, custom fonts, and signatures—all locally in your browser.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-3 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'select', Icon: MousePointer2, label: 'Move' },
                { id: 'text', Icon: Type, label: 'Text' },
                { id: 'tick', Icon: Check, label: 'Tick ✓' },
                { id: 'checkbox', Icon: CheckCircle2, label: 'Box ✓' },
                { id: 'cross', Icon: X, label: 'Cross ✕' },
                { id: 'circle', Icon: Circle, label: 'Circle' },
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
                  if (selectedAnnotation?.type === 'text') {
                    updateSelectedAnnotation({ fontFamily: fam });
                  }
                }}
                title="Font Style"
                className="bg-slate-100 dark:bg-slate-800 text-xs font-semibold rounded-lg px-2.5 py-2 border border-slate-200 dark:border-slate-700"
              >
                <option value="sans">Sans (Clean)</option>
                <option value="serif">Serif (Classic)</option>
                <option value="mono">Mono (Code/ID)</option>
              </select>

              <input
                type="color"
                value={toolColor}
                onChange={(e) => {
                  setToolColor(e.target.value);
                  if (selectedAnnotation?.type === 'text' || selectedAnnotation?.type === 'stamp') {
                    updateSelectedAnnotation({ color: e.target.value });
                  }
                }}
                title="Color Picker"
                className="w-8 h-8 rounded-lg cursor-pointer border border-slate-300 dark:border-slate-700 bg-transparent"
              />

              <select
                value={fontSize}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setFontSize(val);
                  if (selectedAnnotation?.type === 'text') {
                    updateSelectedAnnotation({ fontSize: val });
                  } else if (selectedAnnotation?.type === 'stamp') {
                    updateSelectedAnnotation({ size: val + 4 });
                  }
                }}
                className="bg-slate-100 dark:bg-slate-800 text-xs font-semibold rounded-lg px-2 py-2 border border-slate-200 dark:border-slate-700"
              >
                {[10, 12, 14, 16, 18, 22, 28, 36].map((sz) => (
                  <option key={sz} value={sz}>
                    {sz} px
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
                    Edit Text:
                  </span>
                  <input
                    type="text"
                    value={selectedAnnotation.text}
                    onChange={(e) => updateSelectedAnnotation({ text: e.target.value })}
                    className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 text-sm focus:outline-none"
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
                  Selected — drag to align inside box or delete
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
                onClick={() => setScale((s) => Math.min(2.2, +(s + 0.15).toFixed(2)))}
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
// MODULE 3: MERGE, SPLIT & ORGANIZE PDFs (UNIFORM A4 + DRAG & DROP ORDERING)
// ============================================================================

const MergeSplitModule = ({ notify, onAddToBatch, openPreview }) => {
  const [pageItems, setPageItems] = useState([]);
  const [outputName, setOutputName] = useState('Merged_A4_Document');
  const [forceA4, setForceA4] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [isBuilding, setIsBuilding] = useState(false);
  const [dragIndex, setDragIndex] = useState(null);
  const fileInputRef = useRef(null);
  const imageAddInputRef = useRef(null);

  const handleFilesAdded = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setIsLoading(true);
    try {
      const newItems = [];
      for (const file of files) {
        if (file.type !== 'application/pdf') continue;
        const buffer = await file.arrayBuffer();
        const sourceBytes = new Uint8Array(buffer);
        const pdf = await pdfjsLib.getDocument({ data: sourceBytes.slice() }).promise;

        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          const viewport = page.getViewport({ scale: 0.45 });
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
            thumbUrl: canvas.toDataURL('image/jpeg', 0.88),
            rotation: 0,
            selected: true,
          });
        }
      }
      setPageItems((prev) => [...prev, ...newItems]);
      notify(`Added ${newItems.length} PDF page(s). Drag cards to reorder.`, 'success');
    } catch (err) {
      console.error(err);
      notify('Error reading one or more PDF files.', 'error');
    } finally {
      setIsLoading(false);
      e.target.value = '';
    }
  };

  const handleImagesAddedToSequence = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const added = [];
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue;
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
    notify(`Inserted ${added.length} image page(s) into sequence!`, 'success');
    e.target.value = '';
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
    try {
      const outDoc = await PDFDocument.create();
      const loadedDocsCache = new Map();

      for (const item of list) {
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
            Merge, Split & Drag-Order PDFs / Images (A4 Uniform)
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Drag and drop page thumbnails to reorder, enforce uniform A4 size with margins, and preview before saving.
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

      {isLoading && (
        <div className="bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 rounded-xl p-4 text-sm font-semibold text-indigo-700 dark:text-indigo-300 flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          Rendering PDF page thumbnails...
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
            Drag thumbnails to arrange pages in order, normalize mixed page sizes to A4, or split selected pages into a new PDF.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 max-h-[640px] overflow-y-auto pr-1">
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
              className={`rounded-2xl border p-3 bg-white dark:bg-slate-900 transition flex flex-col justify-between cursor-grab active:cursor-grabbing ${
                item.selected
                  ? 'border-indigo-500 ring-2 ring-indigo-500/20'
                  : 'border-slate-200 dark:border-slate-800 opacity-65'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-xs font-bold">
                  <GripVertical className="w-3.5 h-3.5 text-slate-400" />
                  <input
                    type="checkbox"
                    checked={item.selected}
                    onChange={() => toggleSelect(item.id)}
                    className="rounded accent-indigo-600 w-4 h-4"
                  />
                  #{idx + 1}
                </label>
                <button
                  onClick={() => removeItem(item.id)}
                  className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                  title="Remove"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div
                onClick={() => toggleSelect(item.id)}
                className="cursor-pointer bg-slate-100 dark:bg-slate-950 rounded-xl p-2 flex items-center justify-center h-44 overflow-hidden"
              >
                <img
                  src={item.thumbUrl}
                  alt={`Page ${idx + 1}`}
                  style={{ transform: `rotate(${item.rotation}deg)` }}
                  className="max-h-40 max-w-full object-contain shadow transition-transform duration-200 pointer-events-none"
                />
              </div>

              <div className="mt-2.5 space-y-2">
                <div className="text-[11px] text-slate-500 truncate">
                  {item.sourceName} {item.kind === 'pdf_page' ? `• p.${item.pageIndex + 1}` : '• Image'}
                </div>

                <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-100 dark:border-slate-800">
                  <button
                    onClick={() => moveItem(idx, -1)}
                    disabled={idx === 0}
                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-30 hover:bg-slate-200 cursor-pointer"
                    title="Move Earlier"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => rotateItem(item.id)}
                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 cursor-pointer"
                    title="Rotate 90°"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => moveItem(idx, 1)}
                    disabled={idx === pageItems.length - 1}
                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-30 hover:bg-slate-200 cursor-pointer"
                    title="Move Later"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// MODULE 4: PASSPORT PHOTO, SIGNATURE & HAIR-SAFE BG CHANGER STUDIO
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

const PassportMakerModule = ({ notify, onAddToBatch, openPreview }) => {
  const [activeSubTab, setActiveSubTab] = useState('bgchanger');

  // Passport state
  const [photoSrc, setPhotoSrc] = useState(null);
  const [presetId, setPresetId] = useState('in_passport');
  const [zoom, setZoom] = useState(1.1);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [brightness, setBrightness] = useState(5);
  const [contrast, setContrast] = useState(8);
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

  // Replacement background options: 'color' | 'image' | 'transparent'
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

  // 1. Upload subject photo -> automatically detect its own background color
  const handleBgTargetUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = reader.result;
      setBgTargetSrc(dataUrl);
      setFgScale(1.0);
      setFgOffsetX(0);
      setFgOffsetY(0);
      const detectedHex = await detectDominantBackgroundHex(dataUrl);
      setKeyColorHex(detectedHex);
      notify(`Auto-detected background color (${detectedHex.toUpperCase()})!`, 'success');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // 2. Extract hair-safe transparent cutout whenever foreground or keying settings change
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

  // 3. Composite transparent cutout onto selected RGB color, custom background photo, or transparent PNG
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

  // Sample exact pixel color when user clicks the preview in Eyedropper mode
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

  // Extract background color from the uploaded replacement image so user can use its color directly
  const applyColorFromReferenceImage = async () => {
    if (!bgImageSrc) return;
    const hex = await detectDominantBackgroundHex(bgImageSrc);
    setBgColorHex(hex);
    setBgMode('color');
    notify(`Extracted background color ${hex.toUpperCase()} from reference photo!`, 'success');
  };

  // Interactive drag of the cutout subject inside the background preview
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

  const sendBgResultToPassport = () => {
    if (!bgResultUrl) return;
    setPhotoSrc(bgResultUrl);
    setActiveSubTab('passport');
    notify('Sent updated portrait directly to Passport Sheet builder!', 'success');
  };

  // Passport Canvas Builders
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

    ctx.save();
    ctx.filter = `brightness(${100 + brightness}%) contrast(${100 + contrast}%)`;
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
  }, [photoSrc, activePreset, zoom, offsetX, offsetY, brightness, contrast, borderWidth]);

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
            Passport, Hair-Safe BG Studio & Signature Cleaner
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Auto-detects backgrounds, removes white halos around hair, lets you drag subjects onto custom colors/photos, and builds 300 DPI sheets.
          </p>
        </div>

        <div className="flex flex-wrap bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700 self-start">
          {[
            { id: 'bgchanger', label: 'BG Changer (Auto + Hair Safe)' },
            { id: 'passport', label: 'Passport Sheet' },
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

            {/* Step 1: Source Background Keying & Hair Halo Removal */}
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

            {/* Step 2: Replacement Background Mode */}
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

              {/* Subject Scale & Reset Drag Position */}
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

          {/* Interactive Drag Preview & Actions */}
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
                      Use in Passport Sheet →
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

      {/* SUB-TAB: PASSPORT PHOTO & PRINT SHEET (WITH DRAG-TO-PAN) */}
      {activeSubTab === 'passport' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <button
              onClick={() => photoInputRef.current?.click()}
              className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              {photoSrc ? 'Change Portrait Photo' : 'Upload Portrait Photo'}
            </button>
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => setPhotoSrc(reader.result);
                reader.readAsDataURL(file);
                e.target.value = '';
              }}
              className="hidden"
            />

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                1. Photo Size Standard (300 DPI)
              </label>
              <select
                value={presetId}
                onChange={(e) => setPresetId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm font-semibold"
              >
                {PASSPORT_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                2. Framing & Lighting (Or Drag Photo Preview)
              </div>

              <div>
                <div className="flex justify-between text-xs font-medium mb-1">
                  <span>Zoom</span>
                  <span>{Math.round(zoom * 100)}%</span>
                </div>
                <input
                  type="range"
                  min="0.6"
                  max="2.5"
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
                3. Print Sheet Layout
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
                <h3 className="text-lg font-bold mb-1">Upload a Photo to Begin</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 max-w-sm">
                  Generate both a single 300 DPI digital copy and a multi-copy print sheet with preview.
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
                        title="Drag to pan photo inside passport frame"
                        className="cursor-grab active:cursor-grabbing select-none"
                      >
                        <img
                          src={singlePreviewUrl}
                          alt="Single Passport"
                          draggable={false}
                          className="h-24 w-auto rounded shadow border border-slate-200"
                        />
                      </div>
                    )}
                    <div>
                      <div className="text-sm font-bold">Single Digital Copy (300 DPI)</div>
                      <div className="text-xs text-slate-500">
                        {activePreset.wMm}×{activePreset.hMm} mm • Drag thumbnail to center face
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

const SizeOptimizerModule = ({ notify, onAddToBatch, openPreview }) => {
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
    try {
      const targetBytes =
        targetUnit === 'MB' ? targetValue * 1024 * 1024 : targetValue * 1024;
      const minBytes = mode === 'range' ? minValueKb * 1024 : 0;

      if (sourceFile.type.startsWith('image/')) {
        const img = await loadImage(sourceFile.dataUrl);
        let scale = 1.0;
        let bestBlob = null;

        for (let step = 0; step < 8; step++) {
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

        let renderScale = 1.5;
        let jpegQuality = 0.82;
        let bestPdfBlob = null;

        for (let attempt = 0; attempt < 6; attempt++) {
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
          jpegQuality = Math.max(0.3, jpegQuality - 0.12);
          renderScale = Math.max(0.75, renderScale * 0.85);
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
// MODULE 6: WORD <-> PDF CONVERTER
// ============================================================================

const WordPdfModule = ({ notify, onAddToBatch, openPreview }) => {
  const [docxFile, setDocxFile] = useState(null);
  const [docxHtml, setDocxHtml] = useState('');
  const [docxText, setDocxText] = useState('');
  const [docxOutName, setDocxOutName] = useState('Word_Converted');
  const [isConvertingDocx, setIsConvertingDocx] = useState(false);

  const [pdfFile, setPdfFile] = useState(null);
  const [extractedPages, setExtractedPages] = useState([]);
  const [pdfOutName, setPdfOutName] = useState('PDF_Extracted_Text');
  const [isExtractingPdf, setIsExtractingPdf] = useState(false);

  const docxInputRef = useRef(null);
  const pdfInputRef = useRef(null);

  const handleDocxUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsConvertingDocx(true);
    try {
      setDocxFile(file);
      setDocxOutName(file.name.replace(/\.docx$/i, ''));
      const buf = await file.arrayBuffer();
      const mammothMod = await import('mammoth');
      const mammoth = mammothMod.default || mammothMod;
      const htmlRes = await mammoth.convertToHtml({ arrayBuffer: buf });
      const textRes = await mammoth.extractRawText({ arrayBuffer: buf });
      setDocxHtml(htmlRes.value || '');
      setDocxText(textRes.value || '');
      notify(`Loaded "${file.name}" for Word-to-PDF conversion!`, 'success');
    } catch (err) {
      console.error(err);
      notify('Install "mammoth" (npm install mammoth) to parse .docx files in-browser.', 'error');
    } finally {
      setIsConvertingDocx(false);
      e.target.value = '';
    }
  };

  const buildPdfFromDocxText = async () => {
    const pdfDoc = await PDFDocument.create();
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const margin = 48;
    const fontSize = 11;
    const lineHeight = 16;
    const maxWidth = A4_WIDTH - margin * 2;

    const rawLines = (docxText || docxHtml.replace(/<[^>]+>/g, ' ')).split(/\r?\n/);
    const wrappedLines = [];

    for (const para of rawLines) {
      const words = para.trim().split(/\s+/).filter(Boolean);
      if (!words.length) {
        wrappedLines.push('');
        continue;
      }
      let current = words[0];
      for (let i = 1; i < words.length; i++) {
        const test = `${current} ${words[i]}`;
        if (font.widthOfTextAtSize(test, fontSize) <= maxWidth) {
          current = test;
        } else {
          wrappedLines.push(current);
          current = words[i];
        }
      }
      wrappedLines.push(current);
    }

    let page = pdfDoc.addPage([A4_WIDTH, A4_HEIGHT]);
    let y = A4_HEIGHT - margin;

    for (const line of wrappedLines) {
      if (y < margin + lineHeight) {
        page = pdfDoc.addPage([A4_WIDTH, A4_HEIGHT]);
        y = A4_HEIGHT - margin;
      }
      if (line) {
        page.drawText(line.replace(/[^\x20-\x7E]/g, ' '), {
          x: margin,
          y,
          size: fontSize,
          font,
          color: rgb(0.1, 0.12, 0.16),
        });
      }
      y -= lineHeight;
    }

    const bytes = await pdfDoc.save();
    return new Blob([bytes], { type: 'application/pdf' });
  };

  const handleDocxExport = async (mode) => {
    if (!docxText && !docxHtml) return;
    setIsConvertingDocx(true);
    try {
      const blob = await buildPdfFromDocxText();
      const clean = `${(docxOutName.trim() || 'Word_Converted').replace(/\.pdf$/i, '')}.pdf`;
      if (mode === 'zip') {
        onAddToBatch(blob, clean);
      } else if (mode === 'preview') {
        openPreview({
          kind: 'pdf',
          url: URL.createObjectURL(blob),
          blob,
          filename: clean,
          subtitle: `A4 PDF from ${docxFile?.name || 'Word document'} • ${formatBytes(blob.size)}`,
        });
      } else {
        downloadBlob(blob, clean);
        notify(`Downloaded "${clean}"!`, 'success');
      }
    } finally {
      setIsConvertingDocx(false);
    }
  };

  const handlePdfToDocxExtract = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsExtractingPdf(true);
    try {
      setPdfFile(file);
      setPdfOutName(file.name.replace(/\.pdf$/i, ''));
      const buf = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
      const pagesOut = [];

      for (let p = 1; p <= pdf.numPages; p++) {
        const page = await pdf.getPage(p);
        const content = await page.getTextContent();
        const text = content.items
          .map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : ''))
          .join('');
        pagesOut.push({ pageNum: p, text: text.trim() });
      }
      setExtractedPages(pagesOut);
      notify(`Extracted text from ${pdf.numPages} PDF page(s).`, 'success');
    } catch (err) {
      console.error(err);
      notify('Failed to extract text from PDF.', 'error');
    } finally {
      setIsExtractingPdf(false);
      e.target.value = '';
    }
  };

  const downloadAsDocx = async () => {
    if (!extractedPages.length) return;
    setIsExtractingPdf(true);
    try {
      const docxMod = await import('docx');
      const { Document, Packer, Paragraph, TextRun, HeadingLevel } = docxMod;

      const children = [];
      for (const pg of extractedPages) {
        children.push(
          new Paragraph({
            text: `Page ${pg.pageNum}`,
            heading: HeadingLevel.HEADING_2,
          })
        );
        const lines = (pg.text || '[No embedded text layer — scanned page]').split(/\n+/);
        for (const ln of lines) {
          if (ln.trim()) {
            children.push(new Paragraph({ children: [new TextRun(ln.trim())] }));
          }
        }
      }

      const doc = new Document({ sections: [{ children }] });
      const blob = await Packer.toBlob(doc);
      const clean = `${(pdfOutName.trim() || 'PDF_Extracted_Text').replace(/\.docx$/i, '')}.docx`;
      downloadBlob(blob, clean);
      notify(`Downloaded "${clean}"!`, 'success');
    } catch (err) {
      console.error(err);
      notify('Install "docx" (npm install docx) to export .docx files.', 'error');
    } finally {
      setIsExtractingPdf(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            Word (.docx) to A4 PDF
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Convert Word documents into A4 PDFs locally in your browser.
          </p>
        </div>

        <button
          onClick={() => docxInputRef.current?.click()}
          className="w-full py-2.5 px-4 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
        >
          <Upload className="w-4 h-4" />
          {docxFile ? `Change (${docxFile.name})` : 'Upload Word (.docx) File'}
        </button>
        <input
          ref={docxInputRef}
          type="file"
          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          onChange={handleDocxUpload}
          className="hidden"
        />

        {(docxHtml || docxText) && (
          <>
            <div className="max-h-56 overflow-y-auto p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs leading-relaxed whitespace-pre-wrap">
              {docxText}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={docxOutName}
                onChange={(e) => setDocxOutName(e.target.value)}
                className="flex-1 min-w-[140px] px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-semibold"
              />
              <button
                onClick={() => handleDocxExport('preview')}
                disabled={isConvertingDocx}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-indigo-600" />
                Preview
              </button>
              <button
                onClick={() => handleDocxExport('download')}
                disabled={isConvertingDocx}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Save PDF
              </button>
            </div>
          </>
        )}
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2">
            <FileText className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            PDF to Word (.docx)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Extract text from selectable PDFs into an editable Word (.docx) document.
          </p>
        </div>

        <button
          onClick={() => pdfInputRef.current?.click()}
          className="w-full py-2.5 px-4 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
        >
          <Upload className="w-4 h-4" />
          {pdfFile ? `Change (${pdfFile.name})` : 'Upload PDF File'}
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
            <div className="max-h-56 overflow-y-auto p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs leading-relaxed whitespace-pre-wrap">
              {extractedPages.map((p) => `--- Page ${p.pageNum} ---\n${p.text || '(No text layer)'}\n\n`).join('')}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={pdfOutName}
                onChange={(e) => setPdfOutName(e.target.value)}
                className="flex-1 min-w-[140px] px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-semibold"
              />
              <button
                onClick={downloadAsDocx}
                disabled={isExtractingPdf}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download .docx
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

const BatchZipModule = ({ files, setFiles, notify }) => {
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
    try {
      const zip = new JSZip();
      for (const f of files) {
        const buf = await f.blob.arrayBuffer();
        zip.file(f.name, buf);
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      const clean = `${(zipName.trim() || 'Bundle').replace(/\.zip$/i, '')}.zip`;
      downloadBlob(blob, clean);
      notify(`Bundled ${files.length} files into "${clean}"!`, 'success');
    } catch (err) {
      notify('Failed to create ZIP archive.', 'error');
    } finally {
      setIsZipping(false);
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
  { id: 'scanner', label: 'Camera Scanner', Icon: ScanLine, badge: 'Color + Crop' },
  { id: 'editor', label: 'Edit PDF', Icon: FilePenLine, badge: 'Fonts & Ticks' },
  { id: 'merge', label: 'Merge & A4', Icon: Merge, badge: 'A4' },
  { id: 'passport', label: 'Passport & BG', Icon: UserSquare2, badge: 'Hair-Safe' },
  { id: 'optimizer', label: 'KB Size', Icon: Gauge },
  { id: 'wordpdf', label: 'Word ↔ PDF', Icon: FileSpreadsheet },
  { id: 'zip', label: 'Batch ZIP', Icon: Archive },
];

export default function App() {
  const [activeTab, setActiveTab] = useState('passport');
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
          <ScannerModule notify={notify} onAddToBatch={handleAddToBatch} openPreview={openPreview} />
        )}
        {activeTab === 'editor' && (
          <PDFEditorModule notify={notify} onAddToBatch={handleAddToBatch} openPreview={openPreview} />
        )}
        {activeTab === 'merge' && (
          <MergeSplitModule notify={notify} onAddToBatch={handleAddToBatch} openPreview={openPreview} />
        )}
        {activeTab === 'passport' && (
          <PassportMakerModule notify={notify} onAddToBatch={handleAddToBatch} openPreview={openPreview} />
        )}
        {activeTab === 'optimizer' && (
          <SizeOptimizerModule notify={notify} onAddToBatch={handleAddToBatch} openPreview={openPreview} />
        )}
        {activeTab === 'wordpdf' && (
          <WordPdfModule notify={notify} onAddToBatch={handleAddToBatch} openPreview={openPreview} />
        )}
        {activeTab === 'zip' && (
          <BatchZipModule files={batchFiles} setFiles={setBatchFiles} notify={notify} />
        )}
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 py-4 px-4 sm:px-6 text-center text-xs text-slate-600 dark:text-slate-400">
        DocuCafe Pro — Designed by <strong className="text-slate-900 dark:text-slate-100">Prem Kumar</strong>. Runs locally in your browser with zero server uploads.
      </footer>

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