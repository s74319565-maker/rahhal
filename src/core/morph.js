// Minimal DOM patcher: updates only what changed, so focus, caret, scroll
// positions and running CSS transitions survive a re-render.

function keyOf(n) {
  if (n.nodeType !== 1) return '#' + n.nodeType;
  return n.nodeName + '|' + (n.getAttribute('data-key') || '');
}

function patchAttributes(a, b) {
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
  for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
}

function patchNode(a, b, parent) {
  if (keyOf(a) !== keyOf(b)) {
    parent.replaceChild(b, a);
    return;
  }
  if (a.nodeType === 3 || a.nodeType === 8) {
    if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue;
    return;
  }
  if (a.hasAttribute('data-keep')) return; // third-party widgets (map) own their DOM
  patchAttributes(a, b);
  const tag = a.nodeName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    if (a !== document.activeElement && a.value !== b.value) a.value = b.value;
    if (a.checked !== b.checked) a.checked = b.checked;
  }
  patchChildren(a, b);
}

function patchChildren(a, b) {
  const an = [...a.childNodes];
  const bn = [...b.childNodes];
  for (let i = 0; i < bn.length; i++) {
    if (i >= an.length) a.appendChild(bn[i]);
    else patchNode(an[i], bn[i], a);
  }
  for (let i = an.length - 1; i >= bn.length; i--) a.removeChild(an[i]);
}

export function morph(target, markup) {
  const tpl = document.createElement('template');
  tpl.innerHTML = String(markup);
  patchChildren(target, tpl.content);
}
