/** 实际工作簿为默认入口，保留早期模拟任务的交互预览。 */
if (new URLSearchParams(location.search).has('demo')) void import('./main');
else if (new URLSearchParams(location.search).has('reports')) void import('./ServerReport');
else void import('./WorkbookReport');
