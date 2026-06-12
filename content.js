/**
 * Carnival Redactor & Cleaner Content Script (Updated)
 * 
 * Runs at `document_start` to intercept page render, deflection routes,
 * and redact USD/token conversions using MutationObserver.
 */

(function () {
  const forbiddenPaths = ['/bounties', '/explore', '/shop'];

  // Helper to check if a URL is forbidden
  function isForbidden(urlStr) {
    if (!urlStr) return false;
    try {
      // Handle relative paths and convert to absolute
      const absolute = urlStr.startsWith('http')
        ? urlStr
        : window.location.origin + (urlStr.startsWith('/') ? '' : '/') + urlStr;
      
      const url = new URL(absolute);
      const path = url.pathname;
      return forbiddenPaths.some(p => path === p || path.startsWith(p + '/'));
    } catch (e) {
      return false;
    }
  }

  // 1. IMMEDIATE deflection check on script load (document_start)
  if (isForbidden(window.location.href)) {
    // Inject the hide attribute onto the html element to blank the screen immediately
    document.documentElement.setAttribute('data-forbidden-route', 'true');
    
    // Increment deflected count in storage
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get({ deflectedCount: 0 }, (result) => {
        chrome.storage.local.set({ deflectedCount: result.deflectedCount + 1 });
      });
    }
    
    // Redirect back to dashboard
    window.location.replace(window.location.origin + '/');
    return;
  }

  // 2. INJECT main-world routing deflection interceptor (for React/Next.js client-side routing)
  function injectMainWorldScript() {
    const script = document.createElement('script');
    script.textContent = `
      (function() {
        const forbiddenPaths = ${JSON.stringify(forbiddenPaths)};
        
        function isForbidden(urlStr) {
          if (!urlStr) return false;
          try {
            const absolute = urlStr.startsWith('http')
              ? urlStr
              : window.location.origin + (urlStr.startsWith('/') ? '' : '/') + urlStr;
            const url = new URL(absolute);
            const path = url.pathname;
            return forbiddenPaths.some(p => path === p || path.startsWith(p + '/'));
          } catch (e) {
            return false;
          }
        }

        // Intercept pushState & replaceState
        const originalPush = history.pushState;
        const originalReplace = history.replaceState;

        history.pushState = function(state, title, url) {
          if (url && isForbidden(url.toString())) {
            // Dispatch a custom event for extension/test suite communication
            window.dispatchEvent(new CustomEvent('carnival-redactor-deflect', { detail: { url: url.toString() } }));
            window.location.replace(window.location.origin + '/');
            return;
          }
          return originalPush.apply(this, arguments);
        };

        history.replaceState = function(state, title, url) {
          if (url && isForbidden(url.toString())) {
            window.dispatchEvent(new CustomEvent('carnival-redactor-deflect', { detail: { url: url.toString() } }));
            window.location.replace(window.location.origin + '/');
            return;
          }
          return originalReplace.apply(this, arguments);
        };
      })();
    `;
    (document.head || document.documentElement).appendChild(script);
    script.remove();
  }
  injectMainWorldScript();

  // 3. CLICK INTERACTION deflection (catch clicks before routing libraries handle them)
  document.addEventListener('click', (e) => {
    const anchor = e.target.closest('a');
    if (anchor) {
      const href = anchor.getAttribute('href');
      if (href && isForbidden(href)) {
        e.preventDefault();
        e.stopPropagation();
        
        // Track the redirect block
        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
          chrome.storage.local.get({ deflectedCount: 0 }, (result) => {
            chrome.storage.local.set({ deflectedCount: result.deflectedCount + 1 });
          });
        }

        window.location.replace(window.location.origin + '/');
      }
    }
  }, true);

  // 4. REDACTION ENGINE: USD / Token Redactor
  // Generalized expressions to match any USD/Token numbers and rate variables
  const targetRegexes = [
    /fixed\s+rates?:?/i,
    /\d+\s+tokens?\s*=\s*\$\s*\d+/i,
    /\d+\s+hours?\s*=\s*\d+\s+tokens?/i,
    /usd\s+equivalent:?/i,
    /hours?\s+equivalent:?/i,
    /tokens?\s+equivalent:?/i
  ];

  // WeakSet to remember already hidden elements (avoids infinite loops and redundant DOM changes)
  const redactedElements = new WeakSet();

  // Find the appropriate parent layout container to hide
  function findContainerToHide(el) {
    let current = el;
    let container = el;
    
    // Scan up to 3 parent levels to find a logical card/row/list element
    for (let i = 0; i < 3; i++) {
      const parent = current.parentElement;
      if (!parent) break;

      const tagName = parent.tagName.toUpperCase();
      
      // Never hide critical page containers
      if (['BODY', 'HTML', 'MAIN', 'NAV', 'HEADER', 'FOOTER', 'SECTION'].includes(tagName)) {
        break;
      }
      
      const id = parent.id ? parent.id.toLowerCase() : '';
      if (id.includes('root') || id.includes('app') || id.includes('next')) {
        break;
      }
      
      const className = parent.className && typeof parent.className === 'string' ? parent.className.toLowerCase() : '';
      if (className.includes('main') || className.includes('content') || className.includes('page') || className.includes('body-')) {
        break;
      }

      // Check if the parent is a logical block container (list item, row, card, table structures)
      const isContainer =
        ['LI', 'TR', 'TD', 'FORM'].includes(tagName) ||
        className.includes('card') ||
        className.includes('item') ||
        className.includes('row') ||
        className.includes('group') ||
        className.includes('widget') ||
        className.includes('box') ||
        className.includes('stat') ||
        className.includes('conversion') ||
        className.includes('token') ||
        className.includes('rate');

      container = parent;
      current = parent;

      // Stop walking up if we matched a container element
      if (isContainer) {
        break;
      }
    }
    return container;
  }

  // Scan document elements and redact target modules
  function scanAndRedact() {
    // Query elements that are likely text containers
    const elements = document.querySelectorAll('div, section, li, tr, p, span, h1, h2, h3, h4, h5, h6, a, button, label, td, th');
    let newlyRedacted = 0;

    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      if (redactedElements.has(el)) continue;

      // Extract text content
      const text = el.textContent || '';
      if (!text) continue;

      // Find all target regexes that match this element
      const matchedRegexes = [];
      for (const regex of targetRegexes) {
        if (regex.test(text)) {
          matchedRegexes.push(regex);
        }
      }

      if (matchedRegexes.length > 0) {
        // Verify if this element is the deepest container for at least one matched regex.
        // For each matched regex, check if any child element also matches that SAME regex.
        let isDeepestMatch = false;
        
        for (const regex of matchedRegexes) {
          let childMatchesRegex = false;
          for (let j = 0; j < el.children.length; j++) {
            const child = el.children[j];
            if (regex.test(child.textContent || '')) {
              childMatchesRegex = true;
              break;
            }
          }
          // If no child matches this specific regex, then this element is the deepest container for it.
          if (!childMatchesRegex) {
            isDeepestMatch = true;
            break;
          }
        }

        if (isDeepestMatch) {
          const container = findContainerToHide(el);
          if (container && !redactedElements.has(container)) {
            // Completely hide it with custom style rules
            container.style.setProperty('display', 'none', 'important');
            redactedElements.add(container);
            newlyRedacted++;
          }
        }
      }
    }

    if (newlyRedacted > 0 && typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get({ redactedCount: 0 }, (result) => {
        chrome.storage.local.set({ redactedCount: result.redactedCount + newlyRedacted });
      });
    }
  }

  // Debounce the scanning routine using setTimeout to prevent animation frame throttling in iframe/background tabs
  let scanTimeout = null;
  function triggerScan() {
    if (scanTimeout) return;
    scanTimeout = setTimeout(() => {
      scanAndRedact();
      scanTimeout = null;
    }, 0);
  }

  // 5. OBSERVE DOM MUTATIONS
  const observer = new MutationObserver((mutations) => {
    let shouldScan = false;
    for (let i = 0; i < mutations.length; i++) {
      const mutation = mutations[i];
      if (mutation.addedNodes.length > 0) {
        shouldScan = true;
        break;
      }
      if (mutation.type === 'characterData') {
        shouldScan = true;
        break;
      }
    }
    if (shouldScan) {
      triggerScan();
    }
  });

  // Start observing
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true
  });

  // Run initial scan
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', triggerScan);
  } else {
    triggerScan();
  }
})();
