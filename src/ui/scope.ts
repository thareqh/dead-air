/**
 * The tuning scope's picture (Chapter 4): a steady trace, and a ghost of it out of step by how far
 * the dial is from where it should be. Drawn into a canvas that is the scope's screen in the world.
 */
export function drawScope(g: CanvasRenderingContext2D, w: number, h: number, value: number, target: number, time: number, held: number, locked: boolean, band: string): void {
  g.fillStyle = '#030805';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(70, 150, 90, 0.22)';
  g.lineWidth = 1;
  for (let x = 0; x <= w; x += w / 10) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, h);
    g.stroke();
  }
  for (let y = 0; y <= h; y += h / 8) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(w, y);
    g.stroke();
  }
  const err = locked ? 0 : (value - target) / 100;
  const close = Math.abs(value - target) < 2.2;
  const f0 = 3 + (target % 7) * 0.35;
  const trace = (freq: number, phase: number, amp: number, colour: string, width: number, jitter: number): void => {
    g.strokeStyle = colour;
    g.lineWidth = width;
    g.shadowColor = colour;
    g.shadowBlur = 6;
    g.beginPath();
    for (let x = 0; x <= w; x += 3) {
      const u = x / w;
      const y = h * 0.46 + Math.sin(u * Math.PI * 2 * freq + phase + time * 1.5) * amp * (0.75 + 0.25 * Math.sin(u * Math.PI * 3)) + (Math.random() - 0.5) * jitter;
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
    g.shadowBlur = 0;
  };
  trace(f0, 0, h * 0.26, 'rgba(120, 255, 150, 0.95)', 3, 1.2);
  if (!locked) trace(f0 * (1 + err * 1.6), err * 9, h * 0.26 * (1 - Math.abs(err) * 0.6), close ? 'rgba(220, 255, 220, 0.85)' : 'rgba(150, 230, 170, 0.45)', 2, 3 + Math.abs(err) * 26);
  // the scope's own legends, burned into the phosphor
  g.fillStyle = 'rgba(120, 255, 150, 0.7)';
  g.font = 'bold 20px "Courier New", monospace';
  g.fillText(`${band} BAND`, 14, 28);
  g.fillText(locked ? 'LOCK' : `${(value * 0.37 + 2).toFixed(2)} kHz`, w - 150, 28);
  const k = locked ? 1 : Math.min(1, held / 3);
  g.strokeStyle = 'rgba(120, 255, 150, 0.6)';
  g.strokeRect(14, h - 34, w - 28, 18);
  g.fillStyle = 'rgba(120, 255, 150, 0.75)';
  g.fillRect(17, h - 31, (w - 34) * k, 12);
}
