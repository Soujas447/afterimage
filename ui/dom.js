// Element builders. Every string from a run goes in as a text node or an attribute value, never as
// markup, so nothing a run contains can become script or structure. There is no innerHTML here.

const SVG = "http://www.w3.org/2000/svg";

function applyProps(element, props) {
  for (const [name, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (name.startsWith("on") && typeof value === "function") element.addEventListener(name.slice(2), value);
    else element.setAttribute(name, value === true ? "" : String(value));
  }
}

function append(element, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    element.append(typeof child === "object" ? child : document.createTextNode(String(child)));
  }
}

export function h(tag, props, ...children) {
  const element = document.createElement(tag);
  applyProps(element, props);
  append(element, children);
  return element;
}

export function s(tag, props, ...children) {
  const element = document.createElementNS(SVG, tag);
  applyProps(element, props);
  append(element, children);
  return element;
}

export function clear(element) {
  element.replaceChildren();
}
