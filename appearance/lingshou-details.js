/* Format the native card's plain-text fields while preserving inline game markup. */
(() => {
  'use strict';
  const selector = '.jh-lingshou-board .jh-lingshou-extra';
  const labels = /(?:^|(?<=\n))(血脉|性格|化形外观|资质|实战|培养|天赋|装备)[：:]|(?<=　)(策略|形态)[：:]/g;
  const metrics = /(^|[\s、，；])([\p{Script=Han}]{1,12}[ \t]*)([+＋−-]?\d+(?:,\d{3})*(?:\.\d+)?[%％]?)(?=$|[\s、，；。])/gu;
  let observer;

  function highlightMetrics(value) {
    const walker = document.createTreeWalker(value, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      if (node.parentElement.closest('[cmd], [command], a, button')) continue;
      const matches = [...node.data.matchAll(metrics)];
      if (!matches.length) continue;
      const part = document.createDocumentFragment();
      let end = 0;
      for (const match of matches) {
        const start = match.index + match[1].length;
        const metric = document.createElement('span');
        const number = document.createElement('span');
        metric.className = 'wxm-lingshou-metric';
        number.className = 'wxm-lingshou-number';
        number.textContent = match[3];
        metric.append(match[2], number);
        part.append(node.data.slice(end, start), metric);
        end = match.index + match[0].length;
      }
      part.append(node.data.slice(end));
      node.replaceWith(part);
    }
  }

  function formatDetails(detail) {
    if (detail.querySelector(':scope > .wxm-lingshou-detail-row')) return;
    const source = detail.textContent;
    let profileEnd = -1;
    const matches = [...source.matchAll(labels)].filter(match => {
      if (match[1] === '血脉') {
        const newline = source.indexOf('\n', match.index);
        profileEnd = newline === -1 ? source.length : newline;
      }
      return match[1] || match.index < profileEnd;
    });
    if (!matches.length) return;

    // The renderer emits the labels in direct text nodes. Keep markup inside
    // values intact, and leave unexpected templates in their original form.
    const fields = [];
    let offset = 0;
    for (const node of detail.childNodes) {
      const end = offset + node.textContent.length;
      while (fields.length < matches.length && matches[fields.length].index < end) {
        const match = matches[fields.length];
        const start = match.index - offset;
        if (node.nodeType !== Node.TEXT_NODE || start < 0 || start + match[0].length > node.length) return;
        fields.push({node, start, match});
      }
      offset = end;
    }
    if (fields.length !== matches.length) return;

    const formatted = document.createDocumentFragment();
    for (const {node, start, match} of fields.reverse()) {
      const range = document.createRange();
      range.setStart(node, start + match[0].length);
      range.setEnd(detail, detail.childNodes.length);
      const value = document.createElement('span');
      const label = document.createElement('span');
      const row = document.createElement('span');
      value.append(range.extractContents());
      node.deleteData(start, match[0].length);
      value.className = 'wxm-lingshou-detail-value';
      label.className = 'wxm-lingshou-detail-label';
      row.className = 'wxm-lingshou-detail-row';
      label.textContent = match[0];
      if (match[1] === '资质' || match[1] === '实战') highlightMetrics(value);
      row.append(label, value);
      formatted.prepend(row);
    }
    detail.append(formatted);
  }

  globalThis.WXMInkLingshouDetails = {
    start() {
      if (observer || !document.documentElement) return;
      document.querySelectorAll(selector).forEach(formatDetails);
      observer = new MutationObserver(records => {
        const targets = new Set();
        for (const record of records) {
          if (record.target.nodeType === Node.ELEMENT_NODE && record.target.matches(selector)) {
            targets.add(record.target);
          }
          for (const node of record.addedNodes) {
            if (node.nodeType !== Node.ELEMENT_NODE) continue;
            if (node.matches(selector)) targets.add(node);
            node.querySelectorAll(selector).forEach(detail => targets.add(detail));
          }
        }
        for (const detail of targets) if (detail.isConnected) formatDetails(detail);
      });
      observer.observe(document.documentElement, {childList: true, subtree: true});
    },
    stop() {
      observer?.disconnect();
      observer = null;
    },
  };
})();
