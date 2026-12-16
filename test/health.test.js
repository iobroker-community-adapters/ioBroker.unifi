'use strict';

// What the adapter reports to the system health of admin (message getHealth)

const assert = require('node:assert');
const { healthFindings } = require('../build/lib/health');
const { createAdapter } = require('./lib/adapterMock');
const { FakeController } = require('./lib/fakeController');

describe('findings for the system health of admin', function () {
    this.timeout(20000);

    it('reports nothing while the login works', () => {
        assert.deepStrictEqual(healthFindings({ loginProblem: null }), []);
    });

    it('reports a rejected login as error and a blocked one as warning, in all languages', () => {
        for (const problem of ['credentials', 'apiKey', 'mfa']) {
            const [finding] = healthFindings({ loginProblem: problem });
            assert.strictEqual(finding.check, 'loginRejected');
            assert.strictEqual(finding.severity, 'error');
            assert.strictEqual(finding.lens, 'config');
        }
        const [blocked] = healthFindings({ loginProblem: 'blocked' });
        assert.strictEqual(blocked.check, 'loginBlocked');
        assert.strictEqual(blocked.severity, 'warning');

        for (const problem of ['credentials', 'apiKey', 'mfa', 'blocked']) {
            const [finding] = healthFindings({ loginProblem: problem });
            for (const texts of [finding.title, finding.message]) {
                assert.strictEqual(Object.keys(texts).length, 11);
                assert.ok(Object.values(texts).every(text => typeof text === 'string' && text));
            }
        }
    });

    describe('the adapter', () => {
        let controller;
        let adapter;

        beforeEach(() => {
            controller = new FakeController();
            controller.apiKey = 'test-api-key';
        });

        afterEach(async () => {
            adapter?.stopTimers();
            await controller.close();
        });

        /** Sends getHealth like admin and returns the answer */
        function askHealth() {
            adapter.sendTo.resetHistory();
            const callback = { message: { lang: 'en' }, id: 1, ack: false, time: Date.now() };
            adapter.emit('message', {
                command: 'getHealth',
                message: { lang: 'en' },
                from: 'system.adapter.admin.0',
                callback,
            });
            assert.strictEqual(adapter.sendTo.callCount, 1);
            const [to, command, answer, cb] = adapter.sendTo.firstCall.args;
            assert.strictEqual(to, 'system.adapter.admin.0');
            assert.strictEqual(command, 'getHealth');
            assert.strictEqual(cb, callback);
            return answer;
        }

        it('reports a rejected API key until a refresh works again', async () => {
            adapter = createAdapter({
                controllerIp: '127.0.0.1',
                controllerPort: await controller.listen(),
                authMode: 'apiKey',
                apiKey: 'wrong',
                ignoreSSLErrors: true,
            });
            adapter.updateUnifiData = async () => {};
            await adapter.onReady();
            delete adapter.updateUnifiData;

            assert.deepStrictEqual(askHealth(), []);

            await adapter.updateUnifiData(true);
            assert.deepStrictEqual(
                askHealth().map(f => [
                    f.check,
                    f.severity,
                    f.message.en.startsWith('The UniFi console rejects the API key'),
                ]),
                [['loginRejected', 'error', true]],
            );

            // the key is valid again (here: the console accepts it)
            controller.apiKey = 'wrong';
            await adapter.updateUnifiData(true);
            assert.strictEqual(adapter.val('info.connection'), true);
            assert.deepStrictEqual(askHealth(), []);
        });
    });
});
