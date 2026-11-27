/**
 * The pointer in menus and close-ups, as in upmass: a small dot that opens into a ring over anything
 * that can be pressed, and fills warm while held. Only with a mouse, and never while the view is
 * locked to the mouse (in play the pointer is hidden anyway).
 */
export class Cursor {
  private readonly el: HTMLElement;
  private readonly fine = matchMedia('(pointer: fine)').matches;

  constructor() {
    this.el = document.createElement('div');
    this.el.id = 'cursor';
    document.body.append(this.el);
    if (!this.fine) return;
    document.body.classList.add('own-cursor');
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.el.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      const target = e.target as Element | null;
      const hot = !!target?.closest('button:not(:disabled), a, input, select') || document.body.classList.contains('hot');
      this.el.classList.toggle('hot', hot);
      this.el.classList.toggle('in', !document.pointerLockElement);
    });
    window.addEventListener('pointerdown', () => this.el.classList.add('held'));
    window.addEventListener('pointerup', () => this.el.classList.remove('held'));
    document.addEventListener('pointerlockchange', () => this.el.classList.toggle('in', !document.pointerLockElement));
    document.addEventListener('mouseleave', () => this.el.classList.remove('in'));
  }
}
