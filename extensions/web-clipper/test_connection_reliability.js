// extensions/web-clipper/test_connection_reliability.js
// Phase 5.2B: Connection Reliability & State Transition Regression Test Suite

const http = require('http');
const assert = require('assert');

console.log('=== ECHO Web Clipper Phase 5.2B: Connection Reliability Verification ===\n');

// Mock Chrome runtime & storage APIs
function createMockChrome() {
  return {
    runtime: {
      id: 'ceeecehafdiielifgklginjhfdoacfif',
      lastError: null,
      sendMessage: null
    },
    storage: {
      local: {
        data: {},
        get: async (keys) => {
          const res = {};
          keys.forEach(k => { if (k in this.data) res[k] = this.data[k]; });
          return res;
        },
        set: async (obj) => {
          Object.assign(this.data, obj);
        }
      }
    }
  };
}

// 1. Service Worker Health Check & Port Discovery Simulation (using 750ms timeout)
async function checkHealthOnPort(port, token, timeoutMs = 750) {
  return new Promise((resolve) => {
    let settled = false;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: port,
        path: '/api/v1/health',
        method: 'GET',
        headers: token ? { 'Authorization': `Bearer ${token}` } : {}
      },
      (res) => {
        let body = '';
        res.on('data', chunk => body += chunk);
        res.on('end', () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          let data = {};
          try { data = JSON.parse(body); } catch (_) {}
          if (res.statusCode === 200) {
            resolve({ online: true, authenticated: data.authenticated === true, httpStatus: 200, statusCode: 'connected' });
          } else if (res.statusCode === 401) {
            resolve({ online: true, authenticated: false, httpStatus: 401, statusCode: 'invalid_token' });
          } else if (res.statusCode === 403) {
            resolve({ online: true, authenticated: false, httpStatus: 403, statusCode: 'unpaired' });
          } else {
            resolve({ online: false, authenticated: false, httpStatus: res.statusCode, statusCode: 'offline' });
          }
        });
      }
    );

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      req.destroy();
      resolve({ online: false, authenticated: false, httpStatus: 0, statusCode: 'offline', error: 'Timeout' });
    }, timeoutMs);

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ online: false, authenticated: false, httpStatus: 0, statusCode: 'offline', error: err.message });
    });

    req.end();
  });
}

async function discoverActivePortAndHealth(token, configuredPort = 23119, probeTimeoutMs = 750) {
  const fallbackPort = configuredPort === 23119 ? 23120 : 23119;
  const primaryResult = await checkHealthOnPort(configuredPort, token, probeTimeoutMs);
  if (primaryResult.online) {
    return { ...primaryResult, port: configuredPort };
  }
  const fallbackResult = await checkHealthOnPort(fallbackPort, token, probeTimeoutMs);
  if (fallbackResult.online) {
    return { ...fallbackResult, port: fallbackPort };
  }
  return {
    online: false,
    authenticated: false,
    port: configuredPort,
    statusCode: 'offline',
    error: `Both ports (${configuredPort}, ${fallbackPort}) are offline`
  };
}

// 2. Mock Popup State Machine Simulation
class PopupStateMachine {
  constructor(workerHandler) {
    this.workerHandler = workerHandler;
    this.statusText = 'Checking...';
    this.statusClass = 'status-offline';
    this.statusTitle = '';
    this.currentStatusSeq = 0;
    this.stateTransitions = [];
  }

  sendMessageToWorker(msg, timeoutMs = 5000) {
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve({ success: false, error: 'Worker response timed out' });
        }
      }, timeoutMs);

      try {
        this.workerHandler(msg, (response) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(response);
        });
      } catch (err) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ success: false, error: err.message });
      }
    });
  }

  recordState(text, cls) {
    this.statusText = text;
    this.statusClass = cls;
    this.stateTransitions.push({ text, cls });
  }

  async refreshStatus() {
    const seq = ++this.currentStatusSeq;

    this.recordState('Connecting...', 'status-badge status-connecting');

    // First attempt
    let resp = await this.sendMessageToWorker({ type: 'CHECK_STATUS' }, 5000);

    if (seq !== this.currentStatusSeq) {
      return; // stale request discarded
    }

    const isTransientFailure = !resp || !resp.success || resp.status === 'offline';
    const isDeterministicAuthError = resp && resp.success && (resp.status === 'unpaired' || resp.status === 'invalid_token' || resp.status === 'incomplete_config');

    if (isTransientFailure && !isDeterministicAuthError) {
      await new Promise((r) => setTimeout(r, 50)); // scaled pause for fast test

      if (seq !== this.currentStatusSeq) {
        return;
      }

      // Retry exactly once
      resp = await this.sendMessageToWorker({ type: 'CHECK_STATUS' }, 5000);

      if (seq !== this.currentStatusSeq) {
        return;
      }
    }

    if (!resp || !resp.success) {
      this.recordState('Offline', 'status-badge status-offline');
      return;
    }

    switch (resp.status) {
      case 'connected':
        this.recordState(`Online (:${resp.port})`, 'status-badge status-online');
        break;
      case 'unpaired':
        this.recordState('Unpaired', 'status-badge status-warn');
        break;
      case 'invalid_token':
        this.recordState('Invalid Token', 'status-badge status-danger');
        break;
      case 'incomplete_config':
        this.recordState('Unpaired', 'status-badge status-warn');
        break;
      case 'offline':
      default:
        this.recordState('Offline', 'status-badge status-offline');
        break;
    }
  }
}

// Test Runner
async function runTests() {
  let passed = 0;

  // Case 1: Primary-port server immediately reachable -> Online (:23119)
  {
    console.log('--- Test 1: Primary port reachable immediately ---');
    const srv = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', authenticated: true }));
    }).listen(23119, '127.0.0.1');

    await new Promise(r => srv.once('listening', r));

    const result = await discoverActivePortAndHealth('valid-tok', 23119, 750);
    assert.strictEqual(result.online, true);
    assert.strictEqual(result.port, 23119);
    assert.strictEqual(result.statusCode, 'connected');

    srv.close();
    await new Promise(r => srv.once('close', r));
    console.log('✔ Test 1 Passed: Primary port 23119 connected.');
    passed++;
  }

  // Case 2: Primary port unavailable, fallback port 23120 reachable within 750ms probe (< 1.6s total)
  {
    console.log('\n--- Test 2: Fallback port 23120 reachable after 750ms probe (< 1.6s) ---');
    const srv = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', authenticated: true }));
    }).listen(23120, '127.0.0.1');

    await new Promise(r => srv.once('listening', r));

    const startTime = Date.now();
    const result = await discoverActivePortAndHealth('valid-tok', 23119, 750);
    const duration = Date.now() - startTime;

    assert.strictEqual(result.online, true);
    assert.strictEqual(result.port, 23120);
    assert.strictEqual(result.statusCode, 'connected');
    assert.ok(duration < 1600, `Duration was ${duration}ms, expected < 1600ms`);

    srv.close();
    await new Promise(r => srv.once('close', r));
    console.log(`✔ Test 2 Passed: Fallback port discovered in ${duration}ms (< 1600ms).`);
    passed++;
  }

  // Case 3: Both ports unavailable -> clean Offline within 1.6s
  {
    console.log('\n--- Test 3: Both ports unavailable -> clean Offline (< 1.6s) ---');
    const startTime = Date.now();
    const result = await discoverActivePortAndHealth('valid-tok', 23119, 750);
    const duration = Date.now() - startTime;

    assert.strictEqual(result.online, false);
    assert.strictEqual(result.statusCode, 'offline');
    assert.ok(duration < 1600, `Duration was ${duration}ms, expected < 1600ms`);
    console.log(`✔ Test 3 Passed: Both ports offline resolved in ${duration}ms.`);
    passed++;
  }

  // Case 4: Service worker responds within 5s timeout -> successful resolution
  {
    console.log('\n--- Test 4: Service worker responds within 5s timeout ---');
    const popup = new PopupStateMachine((msg, sendResponse) => {
      setTimeout(() => {
        sendResponse({ success: true, status: 'connected', port: 23119, queueCount: 0 });
      }, 350); // responds within 5000ms
    });

    await popup.refreshStatus();
    assert.strictEqual(popup.statusText, 'Online (:23119)');
    assert.strictEqual(popup.stateTransitions[0].text, 'Connecting...');
    assert.strictEqual(popup.stateTransitions[1].text, 'Online (:23119)');
    console.log('✔ Test 4 Passed: Delayed response within 5s accepted successfully.');
    passed++;
  }

  // Case 5: Service worker timeout exceeds 5s -> resolves to Offline gracefully
  {
    console.log('\n--- Test 5: Service worker timeout exceeds 5s -> Offline ---');
    let callCount = 0;
    const popup = new PopupStateMachine((msg, sendResponse) => {
      callCount++;
      // Never calls sendResponse -> trigger timeout
    });

    // Run with 100ms timeout for test speed
    const origSend = popup.sendMessageToWorker.bind(popup);
    popup.sendMessageToWorker = (msg) => origSend(msg, 100);

    await popup.refreshStatus();
    assert.strictEqual(popup.statusText, 'Offline');
    // First attempt times out -> retry times out -> Offline
    assert.strictEqual(callCount, 2);
    console.log('✔ Test 5 Passed: Timeout cleanly caught and resolved to Offline.');
    passed++;
  }

  // Case 6: First check fails (transient), retry succeeds -> Online (:23119)
  {
    console.log('\n--- Test 6: First attempt transient failure, 1 retry succeeds -> Online ---');
    let attempts = 0;
    const popup = new PopupStateMachine((msg, sendResponse) => {
      attempts++;
      if (attempts === 1) {
        sendResponse({ success: true, status: 'offline', error: 'Port unreachable' });
      } else {
        sendResponse({ success: true, status: 'connected', port: 23119 });
      }
    });

    await popup.refreshStatus();
    assert.strictEqual(attempts, 2, 'Must perform exactly 1 retry');
    assert.strictEqual(popup.statusText, 'Online (:23119)');
    // Crucial: UI should not have flickered to 'Offline' during the retry
    const intermediateStates = popup.stateTransitions.map(s => s.text);
    assert.deepStrictEqual(intermediateStates, ['Connecting...', 'Online (:23119)']);
    console.log('✔ Test 6 Passed: Transient failure recovered on retry without premature Offline flicker.');
    passed++;
  }

  // Case 7: Both attempts fail -> concludes Offline after exactly 1 retry
  {
    console.log('\n--- Test 7: Both attempts fail -> Offline after exactly 1 retry ---');
    let attempts = 0;
    const popup = new PopupStateMachine((msg, sendResponse) => {
      attempts++;
      sendResponse({ success: true, status: 'offline', error: 'Connection refused' });
    });

    await popup.refreshStatus();
    assert.strictEqual(attempts, 2, 'Must perform exactly 1 retry (total 2 attempts)');
    assert.strictEqual(popup.statusText, 'Offline');
    const intermediateStates = popup.stateTransitions.map(s => s.text);
    assert.deepStrictEqual(intermediateStates, ['Connecting...', 'Offline']);
    console.log('✔ Test 7 Passed: Persistent failure transitions to Offline after exactly 1 retry.');
    passed++;
  }

  // Case 8: No premature Offline during Connecting state
  {
    console.log('\n--- Test 8: No premature Offline while connecting ---');
    const popup = new PopupStateMachine((msg, sendResponse) => {
      // In-flight
      assert.strictEqual(popup.statusText, 'Connecting...');
      sendResponse({ success: true, status: 'connected', port: 23119 });
    });

    await popup.refreshStatus();
    assert.strictEqual(popup.stateTransitions[0].text, 'Connecting...');
    console.log('✔ Test 8 Passed: Status starts at Connecting... and never prematurely shows Offline.');
    passed++;
  }

  // Case 9: Rapid successive refreshStatus calls do not multiply retries or race
  {
    console.log('\n--- Test 9: Rapid overlapping calls do not cause unbounded retries ---');
    let calls = 0;
    const popup = new PopupStateMachine((msg, sendResponse) => {
      calls++;
      setTimeout(() => {
        sendResponse({ success: true, status: 'offline' });
      }, 20);
    });

    // Fire 3 calls rapidly
    const p1 = popup.refreshStatus();
    const p2 = popup.refreshStatus();
    const p3 = popup.refreshStatus();

    await Promise.all([p1, p2, p3]);

    // The earlier calls (1 & 2) aborted their retries due to seq mismatch
    // Only the latest call (p3) completes its retry cycle
    assert.strictEqual(popup.statusText, 'Offline');
    assert.ok(calls <= 4, `Calls was ${calls}, expected <= 4`);
    console.log(`✔ Test 9 Passed: Sequence counter eliminated duplicate retries (calls: ${calls}).`);
    passed++;
  }

  // Case 10: Stale async response discarded when newer request started
  {
    console.log('\n--- Test 10: Stale response discarded by sequence counter ---');
    let slowHandlerResolve;
    let fastHandlerResolve;

    let callCount = 0;
    const popup = new PopupStateMachine((msg, sendResponse) => {
      callCount++;
      if (callCount === 1) {
        // First slow call
        setTimeout(() => {
          sendResponse({ success: true, status: 'offline' });
        }, 80);
      } else {
        // Second faster call resolves as connected
        setTimeout(() => {
          sendResponse({ success: true, status: 'connected', port: 23119 });
        }, 20);
      }
    });

    const slowCall = popup.refreshStatus();
    await new Promise(r => setTimeout(r, 10)); // small delay
    const fastCall = popup.refreshStatus();

    await Promise.all([slowCall, fastCall]);

    // The fast call set 'Online (:23119)'. The stale slow call must NOT overwrite it with 'Offline'!
    assert.strictEqual(popup.statusText, 'Online (:23119)');
    console.log('✔ Test 10 Passed: Stale response safely ignored; latest state preserved.');
    passed++;
  }

  // Case 11: Authentication failure (unpaired / 403) does NOT retry
  {
    console.log('\n--- Test 11: Unpaired (403) does NOT retry ---');
    let attempts = 0;
    const popup = new PopupStateMachine((msg, sendResponse) => {
      attempts++;
      sendResponse({ success: true, status: 'unpaired', error: 'Extension not authorized' });
    });

    await popup.refreshStatus();
    assert.strictEqual(attempts, 1, 'Must NOT retry on authorization rejection');
    assert.strictEqual(popup.statusText, 'Unpaired');
    console.log('✔ Test 11 Passed: Unpaired state returned immediately without redundant retry.');
    passed++;
  }

  // Case 12: Authentication failure (invalid_token / 401) does NOT retry
  {
    console.log('\n--- Test 12: Invalid Token (401) does NOT retry ---');
    let attempts = 0;
    const popup = new PopupStateMachine((msg, sendResponse) => {
      attempts++;
      sendResponse({ success: true, status: 'invalid_token', error: 'Invalid or expired pairing token' });
    });

    await popup.refreshStatus();
    assert.strictEqual(attempts, 1, 'Must NOT retry on token rejection');
    assert.strictEqual(popup.statusText, 'Invalid Token');
    console.log('✔ Test 12 Passed: Invalid Token returned immediately without redundant retry.');
    passed++;
  }

  // Case 13: Unpaired and Offline states remain strictly distinct
  {
    console.log('\n--- Test 13: Unpaired vs Offline state distinction ---');
    const popupUnpaired = new PopupStateMachine((msg, sendResponse) => {
      sendResponse({ success: true, status: 'unpaired', error: 'Forbidden' });
    });
    await popupUnpaired.refreshStatus();

    const popupOffline = new PopupStateMachine((msg, sendResponse) => {
      sendResponse({ success: true, status: 'offline', error: 'Unreachable' });
    });
    await popupOffline.refreshStatus();

    assert.strictEqual(popupUnpaired.statusText, 'Unpaired');
    assert.strictEqual(popupUnpaired.statusClass, 'status-badge status-warn');
    assert.strictEqual(popupOffline.statusText, 'Offline');
    assert.strictEqual(popupOffline.statusClass, 'status-badge status-offline');
    assert.notStrictEqual(popupUnpaired.statusText, popupOffline.statusText);
    console.log('✔ Test 13 Passed: Unpaired and Offline states strictly separated.');
    passed++;
  }

  console.log(`\n=== ALL ${passed}/13 AUTOMATED CONNECTION RELIABILITY TESTS PASSED! ===`);
}

runTests().catch(err => {
  console.error('\n❌ Test Suite Failed:', err);
  process.exit(1);
});
