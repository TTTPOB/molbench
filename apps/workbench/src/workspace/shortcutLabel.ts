export function shortcutLabel(label: string): string {
  const apple = /Mac|iPhone|iPad|iPod/.test(navigator.platform);
  return label.replaceAll('Ctrl/Cmd', apple ? 'Cmd' : 'Ctrl').replaceAll('Alt+', apple ? 'Option+' : 'Alt+');
}
