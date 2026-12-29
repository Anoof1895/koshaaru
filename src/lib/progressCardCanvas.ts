import type { ThemeMode, UiLanguage } from '../types/dictionary.ts';
import type { ProgressDashboardData } from './progressStats.ts';
import { CATEGORY_META, formatBiLabel, t } from './labels.ts';

export const PROGRESS_CARD_WIDTH = 1080;
export const PROGRESS_CARD_HEIGHT = 1350;

export function buildProgressCardFilename(todayKey: string): string {
  const safe = (todayKey || '')
    .trim()
    .replace(/[^0-9a-zA-Z_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `koshaaru-progress-${safe || 'summary'}.png`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

async function ensureFarumaFontLoaded(sampleText: string): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  try {
    await Promise.all([
      document.fonts.load('700 44px "Faruma"', sampleText),
      document.fonts.load('400 24px "Faruma"', sampleText),
    ]);
    await document.fonts.ready;
  } catch {
    // Ignore font preloading errors in older browsers
  }
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}…`;
}

export async function renderProgressCardToCanvas(
  canvas: HTMLCanvasElement,
  data: ProgressDashboardData,
  options: { theme: ThemeMode; lang: UiLanguage }
): Promise<void> {
  const { theme, lang } = options;
  await ensureFarumaFontLoaded('ކޮށާރު ކުރިއެރުން ބަސް ދަސްކުރި');

  canvas.width = PROGRESS_CARD_WIDTH;
  canvas.height = PROGRESS_CARD_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const isDark = theme === 'dark';
  const palette = isDark
    ? {
        bgStart: '#0B161A',
        bgEnd: '#102229',
        cardBg: '#132329',
        innerBg: '#0E1C21',
        sandBg: '#182C33',
        border: '#243E47',
        ink: '#F1F5F9',
        muted: '#9BB0B8',
        lagoon: '#2DD4BF',
        lagoonSoft: 'rgba(45, 212, 191, 0.14)',
        coral: '#FB923C',
        coralSoft: 'rgba(251, 146, 60, 0.16)',
        heat: ['#182C33', '#134E4A', '#0F766E', '#14B8A6', '#2DD4BF'] as const,
      }
    : {
        bgStart: '#FAF7F2',
        bgEnd: '#EFE7DA',
        cardBg: '#FFFFFF',
        innerBg: '#FAF7F2',
        sandBg: '#F2ECE1',
        border: '#E4DCCE',
        ink: '#142126',
        muted: '#52636A',
        lagoon: '#0D6E6E',
        lagoonSoft: 'rgba(13, 110, 110, 0.11)',
        coral: '#D95D39',
        coralSoft: 'rgba(217, 93, 57, 0.13)',
        heat: ['#EFE7DA', '#A7DFD9', '#5BBAB1', '#218F8B', '#0D6E6E'] as const,
      };

  const fontStack =
    '"Faruma", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const monoStack =
    'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

  // 1. Background gradient + decorative Lagoon glow
  const bgGrad = ctx.createLinearGradient(
    0,
    0,
    PROGRESS_CARD_WIDTH,
    PROGRESS_CARD_HEIGHT
  );
  bgGrad.addColorStop(0, palette.bgStart);
  bgGrad.addColorStop(1, palette.bgEnd);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, PROGRESS_CARD_WIDTH, PROGRESS_CARD_HEIGHT);

  const glow = ctx.createRadialGradient(
    PROGRESS_CARD_WIDTH - 150,
    150,
    24,
    PROGRESS_CARD_WIDTH - 150,
    150,
    460
  );
  glow.addColorStop(0, palette.lagoonSoft);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, PROGRESS_CARD_WIDTH, PROGRESS_CARD_HEIGHT);

  // 2. Editorial Card Frame
  const frameX = 56;
  const frameY = 56;
  const frameW = PROGRESS_CARD_WIDTH - 112;
  const frameH = PROGRESS_CARD_HEIGHT - 112;

  drawRoundedRect(ctx, frameX, frameY, frameW, frameH, 44);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  // Top Lagoon -> Coral accent stripe
  ctx.save();
  drawRoundedRect(ctx, frameX, frameY, frameW, frameH, 44);
  ctx.clip();
  const topBarGrad = ctx.createLinearGradient(frameX, 0, frameX + frameW, 0);
  topBarGrad.addColorStop(0, palette.lagoon);
  topBarGrad.addColorStop(0.72, palette.lagoon);
  topBarGrad.addColorStop(1, palette.coral);
  ctx.fillStyle = topBarGrad;
  ctx.fillRect(frameX, frameY, frameW, 12);
  ctx.restore();

  const padX = frameX + 56;
  const contentW = frameW - 112;

  // 3. Brand Header + Date Pill
  let cursorY = frameY + 62;
  drawRoundedRect(ctx, padX, cursorY - 26, 52, 52, 16);
  ctx.fillStyle = palette.lagoon;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(padX + 38, cursorY - 12, 4.5, 0, Math.PI * 2);
  ctx.fillStyle = palette.coral;
  ctx.fill();

  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.font = `700 19px ${fontStack}`;
  ctx.fillStyle = '#FAF7F2';
  ctx.fillText('ބަސް', padX + 26, cursorY + 6);

  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.font = `700 28px ${fontStack}`;
  ctx.fillStyle = palette.ink;
  ctx.fillText(
    t('ކޮށާރު · ކުރިއެރުން', 'Koshaaru · Mastery Progress', lang),
    padX + 68,
    cursorY - 2
  );

  ctx.font = `500 18px ${fontStack}`;
  ctx.fillStyle = palette.muted;
  ctx.fillText(
    t(
      'ދިވެހި ބަސް ދަސްކުރުމުގެ ތަފާސްހިސާބު',
      'Dhivehi Radheef Learning Snapshot',
      lang
    ),
    padX + 68,
    cursorY + 24
  );

  // Date badge on right
  ctx.font = `600 20px ${monoStack}`;
  const dateW = ctx.measureText(data.todayKey).width + 32;
  drawRoundedRect(ctx, padX + contentW - dateW, cursorY - 20, dateW, 42, 14);
  ctx.fillStyle = palette.sandBg;
  ctx.fill();
  ctx.direction = 'ltr';
  ctx.textAlign = 'center';
  ctx.fillStyle = palette.muted;
  ctx.fillText(data.todayKey, padX + contentW - dateW / 2, cursorY + 8);

  // 4. Summary KPIs Strip (4 cards)
  cursorY += 64;
  const kpiGap = 16;
  const kpiW = (contentW - kpiGap * 3) / 4;
  const kpiH = 128;

  const kpis: Array<{
    value: string;
    label: string;
    accent: string;
  }> = [
    {
      value: data.totalMastered.toLocaleString(),
      label: t('ދަސްކުރި ބަސް', 'Mastered', lang),
      accent: palette.lagoon,
    },
    {
      value: `${data.dailyStreak}d`,
      label: t('ސިލްސިލާ', 'Day Streak', lang),
      accent: palette.coral,
    },
    {
      value: `${data.activeDaysLast16Weeks}`,
      label: t('ޙަރަކާތްތެރި ދުވަސް', 'Active Days', lang),
      accent: palette.lagoon,
    },
    {
      value: `${data.unlockedBadgeCount}/${data.badges.length}`,
      label: t('ބެޖުތައް', 'Badges', lang),
      accent: palette.coral,
    },
  ];

  kpis.forEach((kpi, idx) => {
    const x = padX + idx * (kpiW + kpiGap);
    drawRoundedRect(ctx, x, cursorY, kpiW, kpiH, 24);
    ctx.fillStyle = palette.innerBg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = palette.border;
    ctx.stroke();

    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.font = `700 40px ${monoStack}`;
    ctx.fillStyle = kpi.accent;
    ctx.fillText(kpi.value, x + kpiW / 2, cursorY + 62);

    ctx.direction = lang === 'dv' ? 'rtl' : 'ltr';
    ctx.font = `600 18px ${fontStack}`;
    ctx.fillStyle = palette.muted;
    ctx.fillText(
      truncateText(ctx, kpi.label, kpiW - 20),
      x + kpiW / 2,
      cursorY + 100
    );
  });

  // 5. 16-Week Mini Activity Heatmap
  cursorY += kpiH + 28;
  const heatBoxH = 278;
  drawRoundedRect(ctx, padX, cursorY, contentW, heatBoxH, 28);
  ctx.fillStyle = palette.innerBg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  ctx.direction = lang === 'dv' ? 'rtl' : 'ltr';
  ctx.textAlign = lang === 'dv' ? 'right' : 'left';
  ctx.font = `700 22px ${fontStack}`;
  ctx.fillStyle = palette.ink;
  ctx.fillText(
    t('16 ހަފްތާގެ ޙަރަކާތްތެރިކަން', '16-Week Study Activity', lang),
    lang === 'dv' ? padX + contentW - 30 : padX + 30,
    cursorY + 42
  );

  ctx.direction = 'ltr';
  ctx.textAlign = lang === 'dv' ? 'left' : 'right';
  ctx.font = `600 18px ${monoStack}`;
  ctx.fillStyle = palette.lagoon;
  ctx.fillText(
    `${data.totalActionsLast16Weeks.toLocaleString()} ${t('ޙަރަކާތް', 'actions', lang)} · ${t('އެންމެ ދިގު', 'Best', lang)} ${data.longestActiveStreak}d`,
    lang === 'dv' ? padX + 30 : padX + contentW - 30,
    cursorY + 42
  );

  // 16 columns x 7 rows heatmap grid
  const cols = Math.max(1, Math.ceil(data.heatmap.length / 7));
  const rows = 7;
  const gridPadX = 32;
  const gridW = contentW - gridPadX * 2;
  const cellGap = 8;
  const cellSize = Math.min(
    22,
    Math.floor((gridW - (cols - 1) * cellGap) / cols)
  );
  const actualGridW = cols * cellSize + (cols - 1) * cellGap;
  const gridStartX = padX + Math.floor((contentW - actualGridW) / 2);
  const gridStartY = cursorY + 64;

  for (let i = 0; i < data.heatmap.length; i++) {
    const cell = data.heatmap[i];
    const col = Math.floor(i / rows);
    const row = i % rows;
    const cx = gridStartX + col * (cellSize + cellGap);
    const cy = gridStartY + row * (cellSize + cellGap);
    drawRoundedRect(ctx, cx, cy, cellSize, cellSize, 5);
    ctx.fillStyle = palette.heat[cell.level] ?? palette.heat[0];
    ctx.fill();
  }

  // Mini intensity legend
  const legendY = gridStartY + rows * (cellSize + cellGap) + 12;
  const legendStartX = padX + contentW - 30 - 5 * 22 - 48;
  ctx.direction = 'ltr';
  ctx.textAlign = 'right';
  ctx.font = `500 15px ${fontStack}`;
  ctx.fillStyle = palette.muted;
  ctx.fillText(t('މަދު', 'Less', lang), legendStartX - 8, legendY + 13);

  for (let lvl = 0; lvl < 5; lvl++) {
    drawRoundedRect(ctx, legendStartX + lvl * 22, legendY, 16, 16, 4);
    ctx.fillStyle = palette.heat[lvl];
    ctx.fill();
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = palette.muted;
  ctx.fillText(t('ގިނަ', 'More', lang), legendStartX + 5 * 22 + 6, legendY + 13);

  // 6. Middle Two-Column Section: Top Mastered Topics + 5-Game Arcade Summary
  cursorY += heatBoxH + 28;
  const midGap = 20;
  const colW = (contentW - midGap) / 2;
  const midH = 356;

  // Left card: Top Mastered Topics
  drawRoundedRect(ctx, padX, cursorY, colW, midH, 28);
  ctx.fillStyle = palette.innerBg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  ctx.direction = lang === 'dv' ? 'rtl' : 'ltr';
  ctx.textAlign = lang === 'dv' ? 'right' : 'left';
  ctx.font = `700 22px ${fontStack}`;
  ctx.fillStyle = palette.ink;
  ctx.fillText(
    t('އެންމެ ކުރީގައިވާ މައުޟޫޢުތައް', 'Top Mastered Topics', lang),
    lang === 'dv' ? padX + colW - 26 : padX + 26,
    cursorY + 42
  );

  const topTopics = [...data.topicMastery]
    .sort((a, b) => b.masteredCount - a.masteredCount || b.pct - a.pct)
    .slice(0, 4);

  let topicY = cursorY + 78;
  const barTrackW = colW - 52;
  for (const item of topTopics) {
    const label = formatBiLabel(CATEGORY_META[item.category].shortLabel, lang);

    ctx.direction = lang === 'dv' ? 'rtl' : 'ltr';
    ctx.textAlign = lang === 'dv' ? 'right' : 'left';
    ctx.font = `600 18px ${fontStack}`;
    ctx.fillStyle = palette.ink;
    ctx.fillText(
      truncateText(ctx, label, barTrackW - 110),
      lang === 'dv' ? padX + colW - 26 : padX + 26,
      topicY
    );

    ctx.direction = 'ltr';
    ctx.textAlign = lang === 'dv' ? 'left' : 'right';
    ctx.font = `600 17px ${monoStack}`;
    ctx.fillStyle = palette.lagoon;
    ctx.fillText(
      `${item.masteredCount}/${item.totalInTopic}`,
      lang === 'dv' ? padX + 26 : padX + colW - 26,
      topicY
    );

    // Track
    const trackY = topicY + 14;
    drawRoundedRect(ctx, padX + 26, trackY, barTrackW, 12, 6);
    ctx.fillStyle = palette.sandBg;
    ctx.fill();

    // Fill
    const fillRatio =
      item.totalInTopic > 0
        ? Math.min(1, item.masteredCount / item.totalInTopic)
        : 0;
    const fillW = fillRatio > 0 ? Math.max(12, Math.round(barTrackW * fillRatio)) : 0;
    if (fillW > 0) {
      drawRoundedRect(ctx, padX + 26, trackY, fillW, 12, 6);
      ctx.fillStyle = palette.lagoon;
      ctx.fill();
    }

    topicY += 68;
  }

  // Right card: 5-Game Arcade Summary
  const rightX = padX + colW + midGap;
  drawRoundedRect(ctx, rightX, cursorY, colW, midH, 28);
  ctx.fillStyle = palette.innerBg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  ctx.direction = lang === 'dv' ? 'rtl' : 'ltr';
  ctx.textAlign = lang === 'dv' ? 'right' : 'left';
  ctx.font = `700 22px ${fontStack}`;
  ctx.fillStyle = palette.ink;
  ctx.fillText(
    t('5 ކުޅިވަރުގެ ޚުލާޞާ', '5-Game Arcade Summary', lang),
    lang === 'dv' ? rightX + colW - 26 : rightX + 26,
    cursorY + 42
  );

  const gameRows: Array<{ name: string; metric: string }> = [
    {
      name: t('ބަސްލީ (Wordle)', 'Baslee Wordle', lang),
      metric: `${data.games.wordle.played} · ${data.games.wordle.winRatePct}%`,
    },
    {
      name: t('މާނައިން ބަސް', 'Clue Challenge', lang),
      metric: `${data.games.clue.played} · ${data.games.clue.winRatePct}%`,
    },
    {
      name: t('މައުޟޫޢު ކުއިޒް', 'Topic Quiz', lang),
      metric: `${data.games.quiz.played} · ${data.games.quiz.accuracyPct}%`,
    },
    {
      name: t('ރަދީފު މަގު', 'Pathfinder', lang),
      metric: `${data.games.pathfinder.played} · ${data.games.pathfinder.winRatePct}%`,
    },
    {
      name: t('ބަސް-ކޮށާރު', 'Bas-Koshaaru', lang),
      metric: `${data.games.spellingBee.played} · ${data.games.spellingBee.totalWordsFound}w`,
    },
  ];

  let gameY = cursorY + 76;
  for (const row of gameRows) {
    drawRoundedRect(ctx, rightX + 22, gameY - 22, colW - 44, 46, 14);
    ctx.fillStyle = palette.sandBg;
    ctx.fill();

    ctx.direction = lang === 'dv' ? 'rtl' : 'ltr';
    ctx.textAlign = lang === 'dv' ? 'right' : 'left';
    ctx.font = `600 18px ${fontStack}`;
    ctx.fillStyle = palette.ink;
    ctx.fillText(
      truncateText(ctx, row.name, colW - 180),
      lang === 'dv' ? rightX + colW - 36 : rightX + 36,
      gameY + 7
    );

    ctx.direction = 'ltr';
    ctx.textAlign = lang === 'dv' ? 'left' : 'right';
    ctx.font = `700 17px ${monoStack}`;
    ctx.fillStyle = palette.coral;
    ctx.fillText(
      row.metric,
      lang === 'dv' ? rightX + 36 : rightX + colW - 36,
      gameY + 7
    );

    gameY += 54;
  }

  // 7. Cultural Badges Highlight Strip
  cursorY += midH + 24;
  const badgeBoxH = 128;
  drawRoundedRect(ctx, padX, cursorY, contentW, badgeBoxH, 26);
  ctx.fillStyle = palette.sandBg;
  ctx.fill();

  drawRoundedRect(ctx, padX + 20, cursorY + 22, 10, badgeBoxH - 44, 5);
  ctx.fillStyle = palette.coral;
  ctx.fill();

  ctx.direction = lang === 'dv' ? 'rtl' : 'ltr';
  ctx.textAlign = lang === 'dv' ? 'right' : 'left';
  ctx.font = `700 21px ${fontStack}`;
  ctx.fillStyle = palette.ink;
  ctx.fillText(
    t(
      `ސަގާފީ ބެޖުތައް: ${data.unlockedBadgeCount} / ${data.badges.length} ހުޅުވިފައި`,
      `Cultural Badges: ${data.unlockedBadgeCount} of ${data.badges.length} Unlocked`,
      lang
    ),
    lang === 'dv' ? padX + contentW - 28 : padX + 46,
    cursorY + 48
  );

  const unlockedNames = data.badges
    .filter((b) => b.unlocked)
    .slice(0, 4)
    .map((b) => (lang === 'dv' ? b.titleDv : b.titleEn));

  const badgeSubtitle =
    unlockedNames.length > 0
      ? unlockedNames.join('  ·  ')
      : t(
          'ކޮންމެ ދުވަހަކު ބަސް ދަސްކޮށް ސަގާފީ ބެޖުތައް ހޯދާ!',
          'Keep studying daily to unlock Maldivian cultural badges!',
          lang
        );

  ctx.font = `500 19px ${fontStack}`;
  ctx.fillStyle = palette.muted;
  ctx.fillText(
    truncateText(ctx, badgeSubtitle, contentW - 84),
    lang === 'dv' ? padX + contentW - 28 : padX + 46,
    cursorY + 90
  );

  // 8. Footer Divider & Watermark
  const footerTopY = frameY + frameH - 84;
  ctx.beginPath();
  ctx.moveTo(padX, footerTopY);
  ctx.lineTo(padX + contentW, footerTopY);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.font = `600 20px ${fontStack}`;
  ctx.fillStyle = palette.muted;
  ctx.fillText(
    `Koshaaru · ${data.games.totalGamesPlayed.toLocaleString()} games`,
    padX,
    footerTopY + 38
  );

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.font = `700 22px ${fontStack}`;
  ctx.fillStyle = palette.lagoon;
  ctx.fillText('ކޮށާރު', padX + contentW, footerTopY + 38);
}
