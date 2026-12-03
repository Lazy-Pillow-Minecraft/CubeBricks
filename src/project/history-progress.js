export function bindProjectHistoryProgress({ isProjectOpen = () => true } = {}) {
  const status = document.getElementById('projectHistoryProgress');
  const label = status?.querySelector('span');
  const bar = status?.querySelector('progress');
  if (!status || !bar) return;
  const pending = new Map();
  const failures = new Map();
  function render() {
    status.hidden = pending.size === 0 && failures.size === 0;
    bar.hidden = pending.size === 0;
    status.title = [...failures.values()].join('\n');
    if (!pending.size) {
      if (failures.size) label.textContent = '歷史記錄讀取失敗';
      return;
    }
    const total = [...pending.values()].reduce((sum, item) => sum + (item.total || 1), 0);
    const completed = [...pending.values()].reduce((sum, item) => sum + (item.completed || 0), 0);
    bar.value = completed / total;
    label.textContent = `正在讀取歷史記錄 ${Math.floor(bar.value * 100)}%`;
  }
  function forgetProject(journalId) {
    pending.delete(journalId);
    failures.delete(journalId);
    render();
  }
  window.cubeBricksDesktop?.onProjectHistoryProgress?.((progress) => {
    // Import progress can arrive before a tab is created, so keep displaying
    // it. Only errors need a live owner; failed opens already report a toast.
    if (progress.error) {
      pending.delete(progress.journalId);
      if (isProjectOpen(progress.journalId)) failures.set(progress.journalId, progress.error);
      else failures.delete(progress.journalId);
      console.warn('歷史記錄讀取失敗', progress.error);
    } else {
      failures.delete(progress.journalId);
      if (progress.value >= 1) pending.delete(progress.journalId);
      else pending.set(progress.journalId, progress);
    }
    render();
  });
  return { forgetProject };
}
