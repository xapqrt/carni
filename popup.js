/**
 * Carnival Redactor Popup Controller
 * 
 * Manages stats displaying and resetting.
 */

document.addEventListener('DOMContentLoaded', () => {
  const redactedCountEl = document.getElementById('redacted-count');
  const deflectedCountEl = document.getElementById('deflected-count');
  const resetBtn = document.getElementById('reset-btn');

  // Load stats from chrome.storage.local
  function updateStats() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get({ redactedCount: 0, deflectedCount: 0 }, (result) => {
        animateNumber(redactedCountEl, result.redactedCount);
        animateNumber(deflectedCountEl, result.deflectedCount);
      });
    } else {
      // Fallback for testing/debugging outside extension context
      animateNumber(redactedCountEl, 12);
      animateNumber(deflectedCountEl, 3);
    }
  }

  // Smooth number increase animation
  function animateNumber(element, target) {
    let current = parseInt(element.textContent, 10) || 0;
    if (current === target) return;
    
    const duration = 400; // ms
    const startTime = performance.now();

    function update(timestamp) {
      const elapsed = timestamp - startTime;
      const progress = Math.min(elapsed / duration, 1);
      
      // Easing out quadratic
      const ease = progress * (2 - progress);
      const val = Math.floor(current + (target - current) * ease);
      element.textContent = val;

      if (progress < 1) {
        requestAnimationFrame(update);
      } else {
        element.textContent = target;
      }
    }
    requestAnimationFrame(update);
  }

  // Reset statistics handler
  resetBtn.addEventListener('click', () => {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ redactedCount: 0, deflectedCount: 0 }, () => {
        updateStats();
        
        // Provide micro-feedback on button
        const originalText = resetBtn.innerHTML;
        resetBtn.innerHTML = '<span class="btn-icon">✅</span> Cleared';
        resetBtn.style.borderColor = 'var(--success-color)';
        
        setTimeout(() => {
          resetBtn.innerHTML = originalText;
          resetBtn.style.borderColor = '';
        }, 1200);
      });
    }
  });

  // Initial load
  updateStats();
});
