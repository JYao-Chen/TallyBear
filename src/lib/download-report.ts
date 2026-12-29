export function downloadReport(filename: string, lines: string[]) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }));
  link.download = filename + '.txt';
  link.click();
  URL.revokeObjectURL(link.href);
}
