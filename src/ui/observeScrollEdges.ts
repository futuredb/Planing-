// Both the viewport and its contents can resize without a scroll event.
export function observeScrollEdges(panel: HTMLDivElement | null) {
  if (!panel) return
  const sync = () => {
    panel.toggleAttribute('data-fade-top', panel.scrollTop > 1)
    panel.toggleAttribute('data-fade-bottom', panel.scrollHeight - panel.clientHeight - panel.scrollTop > 1)
  }
  sync()
  const resize = new ResizeObserver(sync)
  resize.observe(panel)
  for (const child of panel.children) resize.observe(child)
  panel.addEventListener('scroll', sync, { passive: true })
  return () => {
    resize.disconnect()
    panel.removeEventListener('scroll', sync)
  }
}
