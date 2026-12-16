// Reference-side SSRM datasource and trace helpers. Consumes the same mock
// endpoint and dataset as the OpenGrid conformance pages.
// Exposed as a plain global because the harness pages are framework-free UMD.
window.ConformanceReference = (() => {
  function ssrmDatasource(session) {
    return {
      getRows(params) {
        fetch(`/ssrm?session=${encodeURIComponent(session)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params.request),
        })
          .then(response => {
            if (!response.ok) throw new Error(`SSRM request failed: ${response.status}`);
            return response.json();
          })
          .then(payload => params.success({ rowData: payload.rowData, rowCount: payload.rowCount }))
          .catch(() => params.fail());
      },
    };
  }

  function activePoint() {
    const cell = document.querySelector('.ag-cell-focus');
    if (!cell) return null;
    const row = cell.closest('.ag-row');
    const colId = cell.getAttribute('col-id');
    return {
      row: row ? Number(row.getAttribute('row-index')) : null,
      colId,
      col: colId ? Number(String(colId).slice(1)) : null,
    };
  }

  return { ssrmDatasource, activePoint };
})();
