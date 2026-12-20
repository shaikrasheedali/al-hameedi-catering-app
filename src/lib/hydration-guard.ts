/**
 * Browser extensions such as Bitdefender Anti-Tracker, Grammarly and password
 * managers inject marker attributes into the DOM before React hydrates. React
 * compares the existing DOM against the server-rendered tree and reports a
 * hydration mismatch when it finds attributes that were never rendered by the
 * application. The guard below strips those markers before hydration starts and
 * keeps watching while the page is loading so a late injection cannot break a
 * fresh page load either.
 */

/** Exact marker attributes injected by common browser extensions. */
export const EXTENSION_ARTIFACT_ATTRIBUTES = [
  "bis_skin_checked",
  "bis_register",
  "cz-shortcut-listen",
  "data-new-gr-c-s-check-loaded",
  "data-new-gr-c-s-loaded",
  "data-gr-ext-installed",
  "data-gr-ext-disabled",
  "data-gramm",
  "data-gramm_editor",
  "data-gramm_id",
  "data-gramm_language_tool",
  "data-lt-installed",
  "data-lt-active",
  "data-lpignore",
  "data-lpignore64",
  "data-1p-ignore",
  "data-bwignore",
] as const;

/** Attribute prefixes that are owned by browser extensions and never by the app. */
export const EXTENSION_ARTIFACT_PREFIXES = [
  "bis_",
  "data-dashlane",
  "data-lp",
  "data-1p-",
  "data-bwext",
] as const;

/** Return true when an attribute name is a known browser-extension marker. */
export function isExtensionArtifactAttribute(name: string): boolean {
  const lower = name.toLowerCase();
  if (lower.startsWith("__processed_") && lower.endsWith("__") && lower.length > "__processed___".length) {
    return true;
  }
  if ((EXTENSION_ARTIFACT_ATTRIBUTES as readonly string[]).includes(lower)) return true;
  return EXTENSION_ARTIFACT_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

/**
 * Inline script that runs from the top of <body> (authorised by the request
 * CSP nonce) and removes extension-injected attributes. It stays active until
 * window load and observes body/html directly for dynamic names such as
 * `__processed_<uuid>__`. Removed attributes generate removal records which
 * are ignored, so the observer never loops.
 */
export const HYDRATION_GUARD_SCRIPT = `(function(){var e=${JSON.stringify(
  EXTENSION_ARTIFACT_ATTRIBUTES,
)};var p=${JSON.stringify(
  EXTENSION_ARTIFACT_PREFIXES,
)};var r=document.documentElement;if(!r)return;function a(n){var l=n.toLowerCase();if(l.indexOf("__processed_")===0&&l.slice(-2)==="__"&&l.length>"__processed___".length)return true;for(var i=0;i<e.length;i+=1)if(l===e[i])return true;for(var j=0;j<p.length;j+=1)if(l.indexOf(p[j])===0)return true;return false}function s(el){if(!el||el.nodeType!==1||!el.attributes)return false;var c=false;for(var i=el.attributes.length-1;i>=0;i-=1){var n=el.attributes[i].name;if(a(n)){el.removeAttribute(n);c=true}}return c}function t(el){if(!el||el.nodeType!==1)return;s(el);var q=el.querySelectorAll?el.querySelectorAll("*"):[];for(var i=0;i<q.length;i+=1)s(q[i])}t(r);document.addEventListener("DOMContentLoaded",function(){t(r)});window.addEventListener("load",function(){t(r)});if(typeof MutationObserver!=="function")return;var f=new MutationObserver(function(recs){var d=false;for(var i=0;i<recs.length;i+=1){var x=recs[i];if(x.type==="attributes"){if(x.attributeName&&a(x.attributeName)&&x.target.hasAttribute(x.attributeName)){x.target.removeAttribute(x.attributeName);d=true}}else if(x.type==="childList"){for(var j=0;j<x.addedNodes.length;j+=1){var n=x.addedNodes[j];if(n.nodeType===1)t(n)}}}if(d)t(r)});f.observe(r,{attributes:true,childList:true,subtree:true,attributeFilter:e.slice()});var b=new MutationObserver(function(recs){for(var i=0;i<recs.length;i+=1){var x=recs[i];if(x.type==="attributes"&&x.attributeName&&a(x.attributeName)&&x.target.hasAttribute(x.attributeName)){t(r);return}}});b.observe(r,{attributes:true});if(document.body)b.observe(document.body,{attributes:true})})();`;
