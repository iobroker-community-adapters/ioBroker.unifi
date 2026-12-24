'use strict';

// Writable states that control the UniFi controller

const assert = require('node:assert');
const sinon = require('sinon');
const { createAdapter } = require('./lib/adapterMock');

const MAC = 'aa:bb:cc:dd:ee:01';

describe('control states', () => {
    let adapter;
    let controller;

    beforeEach(() => {
        adapter = createAdapter();
        controller = {
            restartDevice: sinon.stub().resolves([]),
            setLEDOverride: sinon.stub().resolves([]),
            powerCycleSwitchPort: sinon.stub().resolves([]),
            reconnectClient: sinon.stub().resolves([]),
            blockClient: sinon.stub().resolves([]),
            unblockClient: sinon.stub().resolves([]),
            getAccessDevices: sinon.stub().resolves([]),
            setDeviceSettingsBase: sinon.stub().resolves([]),
            createVouchers: sinon.stub().resolves([{ create_time: 1 }]),
            getVouchers: sinon.stub().resolves([]),
        };
        adapter.controllers.default = controller;
    });

    const write = (id, val, ack = false) => adapter.onStateChange(`unifi.0.default.${id}`, { val, ack });

    it('ignores acknowledged values', async () => {
        await write(`devices.${MAC}.restart`, true, true);

        sinon.assert.notCalled(controller.restartDevice);
    });

    it('logs in before a command if no controller is cached', async () => {
        delete adapter.controllers.default;
        adapter.getController = sinon.stub().callsFake(async site => (adapter.controllers[site] = controller));

        await write(`devices.${MAC}.restart`, true);

        sinon.assert.calledOnceWithExactly(adapter.getController, 'default');
        sinon.assert.calledOnceWithExactly(controller.restartDevice, MAC, 'soft');
        sinon.assert.notCalled(adapter.log.error);
    });

    it('restarts a device', async () => {
        await write(`devices.${MAC}.restart`, true);

        sinon.assert.calledOnceWithExactly(controller.restartDevice, MAC, 'soft');
    });

    it('overrides the LED with the ID of the device', async () => {
        adapter.states.set(`unifi.0.default.devices.${MAC}.device_id`, { val: 'dev1', ack: true });

        await write(`devices.${MAC}.led_override`, 'off');

        sinon.assert.calledOnceWithExactly(controller.setLEDOverride, 'dev1', 'off');
    });

    it('confirms the LED override', async () => {
        const id = `unifi.0.default.devices.${MAC}.led_override`;
        adapter.states.set(`unifi.0.default.devices.${MAC}.device_id`, { val: 'dev1', ack: true });
        adapter.states.set(id, { val: 'off', ack: false });

        await write(`devices.${MAC}.led_override`, 'off');

        assert.deepStrictEqual(adapter.states.get(id), { val: 'off', ack: true });
        // the devices are not read, the states of other LEDs may still wait for their commands
        sinon.assert.notCalled(controller.getAccessDevices);

        // rejected command: the next refresh writes the value of the controller back
        controller.setLEDOverride.rejects(new Error('api.err.NoPermission'));
        adapter.states.set(id, { val: 'on', ack: false });
        await write(`devices.${MAC}.led_override`, 'on');
        assert.deepStrictEqual(adapter.states.get(id), { val: 'on', ack: false });
        await adapter.processDevices('default', [{ mac: MAC, device_id: 'dev1', led_override: 'off' }]);

        assert.deepStrictEqual(adapter.states.get(id), { val: 'off', ack: true });
    });

    it('confirms the WLAN with the value of the controller', async () => {
        const id = 'unifi.0.default.wlans.home.enabled';
        const wlan = { _id: 'wlan1', name: 'Home', enabled: true };
        await adapter.processWlans('default', [wlan]);
        controller.disableWLan = sinon.stub().resolves([{ ...wlan, enabled: false }]);

        adapter.states.set(id, { val: false, ack: false });
        await write('wlans.home.enabled', false);

        sinon.assert.calledOnceWithExactly(controller.disableWLan, 'wlan1', true);
        assert.deepStrictEqual(adapter.states.get(id), { val: false, ack: true });

        // rejected command: the next refresh writes the value of the controller back
        controller.disableWLan.rejects(new Error('api.err.NoPermission'));
        adapter.states.set(id, { val: true, ack: false });
        await write('wlans.home.enabled', true);
        await adapter.processWlans('default', [{ ...wlan, enabled: false }]);

        assert.deepStrictEqual(adapter.states.get(id), { val: false, ack: true });
    });

    it('logs an error when the ID of the device for the LED is missing', async () => {
        await write(`devices.${MAC}.led_override`, 'off');

        sinon.assert.notCalled(controller.setLEDOverride);
        sinon.assert.calledWithMatch(adapter.log.error, /device_id/);
    });

    it('power cycles a switch port', async () => {
        await write(`devices.${MAC}.port_table.port_3.port_poe_cycle`, true);

        sinon.assert.calledOnceWithExactly(controller.powerCycleSwitchPort, MAC, '3');
    });

    it('reconnects a client', async () => {
        await write(`clients.${MAC}.reconnect`, true);

        sinon.assert.calledOnceWithExactly(controller.reconnectClient, MAC);
    });

    it('blocks and unblocks a client', async () => {
        await write(`clients.${MAC}.blocked`, true);
        await write(`clients.${MAC}.blocked`, false);

        sinon.assert.calledOnceWithExactly(controller.blockClient, MAC);
        sinon.assert.calledOnceWithExactly(controller.unblockClient, MAC);
    });

    it('creates vouchers with the settings in the order of node-unifi 2', async () => {
        Object.assign(adapter.vouchers, {
            number: '3',
            duration: 1440,
            quota: 2,
            uploadLimit: 1000,
            downloadLimit: '5000',
            byteQuota: 100,
            note: 'Party',
        });

        await write('vouchers.create_vouchers', true);

        sinon.assert.calledOnceWithExactly(controller.createVouchers, 1440, 3, 2, 'Party', 1000, 5000, 100);
        sinon.assert.calledOnce(controller.getVouchers);
        sinon.assert.calledWith(adapter.log.info, 'Vouchers created');
    });

    it('uses the defaults for vouchers that are not configured', async () => {
        await write('vouchers.create_vouchers', true);

        sinon.assert.calledOnceWithExactly(controller.createVouchers, 60, 1, 1, '', 0, 0, 0);
    });

    it('triggers an update without scheduling the next one', async () => {
        adapter.updateUnifiData = sinon.stub().resolves();

        await adapter.onStateChange('unifi.0.trigger_update', { val: true, ack: false });

        sinon.assert.calledOnceWithExactly(adapter.updateUnifiData, true);
    });

    it('ignores false for the buttons and confirms them', async () => {
        adapter.updateUnifiData = sinon.stub().resolves();
        const buttons = {
            [`default.devices.${MAC}.restart`]: controller.restartDevice,
            [`default.devices.${MAC}.port_table.port_3.port_poe_cycle`]: controller.powerCycleSwitchPort,
            [`default.clients.${MAC}.reconnect`]: controller.reconnectClient,
            'default.vouchers.create_vouchers': controller.createVouchers,
            trigger_update: adapter.updateUnifiData,
        };

        for (const [name, command] of Object.entries(buttons)) {
            const id = `unifi.0.${name}`;

            await adapter.onStateChange(id, { val: false, ack: false });
            sinon.assert.notCalled(command);
            assert.strictEqual(adapter.states.has(id), false, name);

            await adapter.onStateChange(id, { val: true, ack: false });
            sinon.assert.calledOnce(command);
            assert.deepStrictEqual(adapter.states.get(id), { val: true, ack: true }, name);
        }
    });

    it('confirms a button also if the command failed', async () => {
        controller.restartDevice.rejects(new Error('api.err.NoPermission'));

        await write(`devices.${MAC}.restart`, true);

        assert.strictEqual(adapter.states.get(`unifi.0.default.devices.${MAC}.restart`).ack, true);
        sinon.assert.calledOnce(adapter.log.error);
    });

    it('still switches off with false', async () => {
        await write(`clients.${MAC}.blocked`, false);

        sinon.assert.calledOnce(controller.unblockClient);
        sinon.assert.notCalled(adapter.setStateAsync);
    });

    describe('PoE', () => {
        const device = poeMode => ({
            mac: MAC,
            device_id: 'dev1',
            port_overrides: [
                { port_idx: 1, poe_mode: 'auto' },
                { port_idx: 3, poe_mode: poeMode },
            ],
        });

        it('switches the PoE of a port and sends the overrides of all ports', async () => {
            controller.getAccessDevices.resolves([device('auto')]);

            await adapter.switchPoeOfPort('default', MAC, '3', false);

            sinon.assert.calledOnceWithExactly(controller.setDeviceSettingsBase, 'dev1', {
                port_overrides: [
                    { port_idx: 1, poe_mode: 'auto' },
                    { port_idx: 3, poe_mode: 'off' },
                ],
            });
        });

        it('switches the PoE on', async () => {
            controller.getAccessDevices.resolves([device('off')]);

            await adapter.switchPoeOfPort('default', MAC, '3', true);

            assert.strictEqual(controller.setDeviceSettingsBase.firstCall.args[1].port_overrides[1].poe_mode, 'auto');
        });

        it('creates the override of a port without one', async () => {
            controller.getAccessDevices.resolves([device('auto')]);

            await adapter.switchPoeOfPort('default', MAC, '5', false);

            sinon.assert.calledOnceWithExactly(controller.setDeviceSettingsBase, 'dev1', {
                port_overrides: [
                    { port_idx: 1, poe_mode: 'auto' },
                    { port_idx: 3, poe_mode: 'auto' },
                    { port_idx: 5, poe_mode: 'off' },
                ],
            });
            sinon.assert.notCalled(adapter.log.error);
        });

        it('creates the overrides of a device without any', async () => {
            controller.getAccessDevices.resolves([{ mac: MAC, device_id: 'dev1' }]);

            await adapter.switchPoeOfPort('default', MAC, '2', true);

            sinon.assert.calledOnceWithExactly(controller.setDeviceSettingsBase, 'dev1', {
                port_overrides: [{ port_idx: 2, poe_mode: 'auto' }],
            });
        });

        it('confirms a value that the port already has', async () => {
            const id = `unifi.0.default.devices.${MAC}.port_table.port_3.port_poe_enabled`;
            controller.getAccessDevices.resolves([
                { ...device('auto'), port_table: [{ port_idx: 3, port_poe: true, poe_mode: 'auto' }] },
            ]);
            adapter.states.set(id, { val: true, ack: false });

            await adapter.switchPoeOfPort('default', MAC, '3', true);

            assert.deepStrictEqual(adapter.states.get(id), { val: true, ack: true });
        });

        it('warns about an unknown device', async () => {
            controller.getAccessDevices.resolves([]);

            await adapter.switchPoeOfPort('default', MAC, '2', true);

            sinon.assert.notCalled(controller.setDeviceSettingsBase);
            sinon.assert.calledWithMatch(adapter.log.warn, /device aa:bb:cc:dd:ee:01 not found/);
        });

        it('is triggered by the port_poe_enabled state', async () => {
            adapter.switchPoeOfPort = sinon.stub().resolves();

            await write(`devices.${MAC}.port_table.port_3.port_poe_enabled`, true);

            sinon.assert.calledOnceWithExactly(adapter.switchPoeOfPort, 'default', MAC, '3', true);
        });
    });
});
