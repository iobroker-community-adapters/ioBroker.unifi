# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

`iobroker.unifi` is an ioBroker adapter that polls a **UniFi Network controller** (classic controller or UniFi OS, e.g. UDM-Pro) with its own HTTPS client (`src/lib/unifiController.ts`, local user or API key) and mirrors sites, clients, devices, WLANs, networks, health, vouchers, DPI statistics and WAN statistics into ioBroker states. A few states are writable and control the controller (WLAN on/off, PoE, LED, restart, block/reconnect clients, create vouchers).

TypeScript (CommonJS output). Sources live in `src/`, the published/runnable code is the compiled `build/` (`package.json` `main` is `build/main.js`). `build/` is gitignored — always run the build before starting the adapter or the tests.

## Commands

```bash
npm run build                             # tasks.ts: clean, tsc -p tsconfig.build.json -> build/, regenerate jsonConfig options
npm run 1-backend                         # only compile
npm run 2-jsonConfig                      # only regenerate the state filter options in admin/jsonConfig.json
npm run watch                             # tsc in watch mode
npm run check                             # type check only (tsconfig.json, noEmit)
npm run lint                              # eslint (@iobroker/eslint-config, flat config)
npx eslint -c eslint.config.mjs --fix src tasks.ts   # autofix + prettier formatting

npm run test:package                      # validates package.json / io-package.json / admin JSON (fast, no build needed)
npm run test:unit                         # mocha test/*.test.js against build/ (needs npm run build first)
npm run test:integration                  # starts a real js-controller + adapter instance
npx mocha test/refresh.test.js --exit --grep "backoff"   # single test
npm run release-patch                     # @alcalzone/release-script, moves README changelog into io-package news
```

There is deliberately **no `prepare` script** — `npm ci`/`npm install` does not build. Because `build/` is neither committed nor built on install, `common.nogit` is `true` in `io-package.json`: the adapter can only be installed from npm, not from GitHub. The integration test requires that **no** js-controller is running on the machine, otherwise it aborts with "JS-Controller is already running!".

## Architecture

### Layout

| Path | Content |
| --- | --- |
| `src/main.ts` | the whole adapter: one `Unifi extends utils.Adapter` class |
| `src/lib/jsonLogic.ts` | the custom json-logic operations used by the object definitions, `applyRule()` |
| `src/lib/objectDefinitions.ts` | loads `admin/lib/objects_*.json`, collects state IDs, builds the jsonConfig options |
| `src/lib/dpiNames.ts` | names of the DPI categories and applications (generated from the old `json_logic.js`) |
| `src/lib/types.ts` | object definitions, UniFi data, filters |
| `src/lib/adapter-config.d.ts` | augments `ioBroker.AdapterConfig` |
| `src/lib/structure.ts` | structure of version 3: `prepareDevice()` (ports with settings, statistics), the move of the objects and states filters of version 2 (`migrateObjectId()`, `migrateFilterPath()`) |
| `src/lib/wan.ts` | WAN statistics of UniFi Network 11+: `summarizeWan()` sums the hourly buckets of `aggregated-dashboard` per WAN group (today/yesterday in local time, last 24 h) |
| `src/lib/unifiController.ts` | HTTPS client of the network application, replaces node-unifi with the same method names |
| `admin/lib/objects_*.json` | **the object definitions** — which objects/states exist and how their values are computed |
| `admin/jsonConfig.json` | the configuration dialog |
| `tasks.ts` | build steps (run by `tsx`) |

`src/lib/adapter-config.d.ts` is hand-maintained and must be kept in sync with `native` in `io-package.json` **and** with `admin/jsonConfig.json`. `test/config.test.js` checks that jsonConfig and `native` have the same keys.

### Object definitions: `admin/lib/objects_*.json`

The states are not created in code. Each `objects_<category>.json` is a tree of definitions:

- `_id`, `type`, `common`, `native`, `value` — fixed parts, or the same keys under `logic` as a **json-logic rule** evaluated against the controller data. A plain string rule is short for `{ "var": "<string>" }`.
- `logic.has` + `logic.has_key` — children; `has_key` names the property of the data that holds their data (`_self` = the data itself). Arrays are iterated.
- `applyJsonLogic()` walks the tree, builds each object, writes it with `extendObjectAsync` **only when it changed** (`ownObjects` cache), converts the value to `common.type` and writes the state only when the value changed or the state has no `ack` (that confirms the commands of the writable states).

The custom operations (`cleanupForUseAsId`, `secondsToMs`, `translateAppCodeToName`, …) are registered on import of `src/lib/jsonLogic.ts`. The files are read from `join(__dirname, '..', '..', 'admin', 'lib')`, i.e. relative to `build/lib` — `admin/lib` must stay in the npm package (`files`).

### Refresh loop

`updateUnifiData()` → `performUpdate()`:

1. `getController('default')` logs in once and caches the `Controller` per site in `controllers`. The client does not log in again by itself, so an expired session is detected by `isAuthenticationError()` (401 or `api.err.LoginRequired`, **not** 403 = missing permission) and handled by `resetControllers()` + one retry — only if cached sessions were used and only for `authMode: 'credentials'`. With an API key (`authMode: 'apiKey'`, header `X-API-KEY`, UniFi OS only) there is no session: a 401 means the key is invalid, expired or deleted.
2. `fetchSites()`, then for every site the fetch methods in `FETCH_METHODS` whose `update.*` flag is set. A failing site or endpoint is logged and skipped (reported in `info.lastError`), it does not abort the refresh.
3. `setClientOnlineStatus()` computes `is_online` from `last_seen_by_uap/usw` — skipped when client data is incomplete, otherwise every client would go offline.

The next refresh is always scheduled in `finally` (`scheduleNextUpdate`, `this.setTimeout`), with backoff 1x, 2x, 4x, 8x, 16x of the interval after consecutive failures, capped at 15 min but never below the interval. `trigger_update` runs a refresh without rescheduling; a scheduled refresh that collides with it reschedules itself. Diagnostic states `info.*` are written with `setStateChangedAsync` and must never break the loop.

Always use `this.setTimeout` / `this.clearTimeout` (adapter-core, auto-cleared on unload), never the globals.

### Filters

- **Objects filter** (`objectsFilter.<category>`, chips in the admin): names/IPs/MACs of objects to skip. For clients, `blacklistClients` turns it into a whitelist.
- **States filter** (`statesFilter.<category>`, multi-select in the admin): the admin stores only the selected **states**. `normalizeStatesFilter()` adds the channels above them (the filter is checked on every level of the tree) and the states in `STATE_DEPENDENCIES` (e.g. `is_online` needs `last_seen_by_uap/usw`). An empty selection means all states. Configurations of the old admin page, which stored the channels too, are read the same way.
- `blacklist`/`whitelist` are the names before 0.5.3; `onReady()` migrates them with `updateConfig()` (the instance restarts).

### Roles and units

Every state in `admin/lib/objects_*.json` has a specific role of the ioBroker state roles; `state` only where none fits (`led_override`). `indicator.reachable` is only for devices that have to be reachable, admin reports them on the system health page: `is_online` of the clients has `sensor.presence`, `up` of the WAN connections has `indicator`. `test/config.test.js` checks the roles, the unified units (`B`, `B/s`, `Mbit/s`, `kbit/s`, `%`, `s`, `min`, `ms`, `°C`, `W`, `V`, `mA`, `dB`, `dBm`, `MB`, `pkts/s`), writable roles and the names of the fixed channels (translated objects). `statesFilter` in `io-package.json` is the recommended selection for **new** instances (existing ones keep theirs); the tests start with empty filters (all states) in `test/lib/adapterMock.js`.

### Structure of version 3

Since 3.0.0 the device folder follows the official UniFi Network API: `prepareDevice()` adds `ports` (every `port_table` entry with its `port_overrides` entry as `settings`) and `statistics` (`sys_stats` + `system-stats`) to the device data before `applyJsonLogic()`; the original properties stay, `switchPoeOfPort()` needs `port_overrides`. Radios keep the controller name as ID (`ra0`, `wifi0`, it differs by model) and get the band as name. Times are ms timestamps (`secondsToMs`, role `value.time`). Alarms and gateway traffic were removed (UniFi Network 10 / 11).

After the first successful refresh of every start `migrateObjects()` moves the objects of version 2 (`migrateObjectId()`): `common.custom` (history adapters) and enum memberships go to the new object, then the old object is deleted. An old object with `custom` whose new object does not exist is kept and named in a warning. `normalizeStatesFilter()` maps the stored selection with `migrateFilterPath()`, the configuration is not rewritten.

### Admin configuration

`admin/jsonConfig.json` (`common.adminUI.config = "json"`). The `options` of the `statesFilter.*` selects are **generated** from `admin/lib/objects_*.json` by `npm run build` / `npm run 2-jsonConfig` — do not edit them by hand. `test/config.test.js` fails if they are out of date.

Translations are the flat `admin/i18n/<lang>.json` files (`"i18n": true`), keys are the English texts of `jsonConfig.json`. The option descriptions are the `common.name` of the state definitions, so they are translation keys too — renaming a state name in `objects_*.json` needs the translations to be renamed as well. `npm run translate` fills missing languages from `en.json`.

Numbers in `native` may be strings: the old admin page stored every input as text. Parse them (`parseInt(String(...))`, `Number(...)`), as `onReady()` does.

### Misc conventions

- The client takes the site from the controller options; its methods have **no site parameter** (same as node-unifi 2). Errors have the shape of the former axios errors (`Request failed with status code <n>` + `response.status/data`, or `meta.msg` as message), `handleError()` relies on it.
- A blocked login of the local user (`AUTHENTICATION_FAILED_ACCOUNT_LOCKED` / `AUTHENTICATION_FAILED_LIMIT_REACHED`, 429) is logged in plain text without stack/Sentry, and the next refresh waits `MAX_BACKOFF_DELAY`. HTTP 502/503/504 (network application not running, e.g. during an update) is a warning, an error only from `REPEATED_FAILURES`; other HTTP ≥ 500 of the controller is one short line (`errorDetail()`: title of the HTML page, `meta.msg` or `error.message`), no Sentry. JSON that ends in the middle (`INCOMPLETE_ANSWER`, seen with the client list of Network 11; the HTTP transfer is complete then) and HTTP ≥ 500 are a warning in a refresh, an error from `REPEATED_FAILURES` and for a command. Failures in a row are the higher value of `consecutiveErrors` (whole refresh) and `failedRequests` (single request). A timeout is a warning without stack, an error only from `REPEATED_FAILURES` (3) failed refreshes in a row. Network errors (`networkErrorText()`: EHOSTUNREACH/ENETUNREACH, ECONNREFUSED, connect ETIMEDOUT, ECONNRESET/socket hang up/`aborted`, EAI_AGAIN) are handled the same way, but before the first successful refresh of a start (`refreshedOnce`) they are an error right away, as they most likely mean a wrong IP address or port.
- `onUnload()` logs the local user out (max. 2 s, global timer on purpose), otherwise every restart leaves a session open on the console. `handleError()` logs nothing after it: a refresh that is still running fails without its controllers.
- `FORBIDDEN_CHARS` in `src/main.ts` and then `this.FORBIDDEN_CHARS` of js-controller are applied to every created object ID. The second one is needed because `extendObject()` replaces e.g. an emoji of the SSID by itself, `setState()` does not. The order (own characters, lower case, js-controller) gives the same IDs as before, do not change it.
- Clients, devices, WLANs and networks go to the log only with `toLogText()`, which hides passwords and keys (`SECRET_FIELD`).
- Kept from the JS version on purpose: `createVouchers()` maps a quota of 0 to 1 and values of unexpected types are converted with `toString()` in `applyJsonLogic()`. `switchPoeOfPort()` creates a missing `port_overrides` entry with only `port_idx` and `poe_mode`.
- `onStateChange()` calls `getController(site)` first, so commands work before the first refresh and after `resetControllers()`. Buttons (`BUTTON_ID`, also for new ones) react only to `true` and are confirmed after the action.
- Gateways get the channels `wan1`/`wan2` from `stat/device` (no extra request): ip, ipv6 (joined with the json-logic operation `join`), up, port (`port_idx`), interface (`uplink_ifname`, e.g. ppp0), speed; latency and availability only while connected. `is_uplink` is not used, it is false for the active WAN of a UDM Pro.
- `processBlockedClients()` reads only the `blocked` states of its own site (`<site>.clients.*.blocked`) and writes changes only.
- `updateWan` is `false` in `io-package.json` on purpose: js-controller adds missing native keys on upgrade, a default of `true` would switch it on for existing instances. `fetchWan()` skips a site after a 404 until the next start. `summarizeWan()` returns `null` for an interval the history does not cover from its start and for a direction without rates.
- The rates `avg_*_rate_bps` of the WAN dashboard are bytes per second despite the name (their sum times the bucket length equals `summary.rx_bytes`).
- The `blocked` state is created for every client (wired too), `reconnect` only for wireless clients (`essid`).
- The rates `tx_bytes-r`/`rx_bytes-r` (wireless, `essid`) and `wired-*_bytes-r` (wired) are 0 when the controller leaves them out (no traffic); `tx_rate`/`rx_rate` come in kbit/s and are stored in Mbit/s.
- `main.ts` exports a factory when required (compact mode) and self-starts when run directly.

## Tests

The unit tests in `test/*.test.js` load the compiled `build/main.js` with `proxyquire` (build first):

| File | Content |
| --- | --- |
| `test/lib/adapterMock.js` | `AdapterMock`: replaces `utils.Adapter` with an in-memory database of objects and states (all methods are sinon spies, `adapter.val(id)` reads a state); `createAdapter(config, stubs)` |
| `test/lib/fakeController.js` | HTTPS server that answers like a UniFi OS console, used with the **real** client. `apiKey` enables the header `X-API-KEY`, `logouts` counts the logouts. `responses['stat/sta'] = [...]` sets the data of a path, `requestsTo(path)` returns the received requests, `expireSession()` invalidates the login. The certificate in `test/fixtures` is a self-signed test certificate for 127.0.0.1. |
| `test/controller.test.js` | end-to-end against the fake controller: objects/states, re-login, vouchers, WLAN switch |
| `test/objects.test.js` | object creation from `admin/lib/objects_*.json`, filters, deleting vouchers, `is_online`, blocked clients, the device structure of version 3 |
| `test/control.test.js` | the writable states (`onStateChange`), PoE, vouchers |
| `test/refresh.test.js` | refresh loop: re-login, backoff, overlapping refreshes, failure isolation |
| `test/startup.test.js` | `onReady` (old text configs, migration, missing login), `handleError`, validation of the controller data |
| `test/config.test.js` | jsonConfig ↔ `native`, generated options, states filter normalization |
| `test/jsonLogic.test.js` | the json-logic operations and the option generator |
| `test/structure.test.js` | `prepareDevice()`, the table old → new IDs (`migrateObjectId()`, `migrateFilterPath()`) and `migrateObjects()` |
| `test/wan.test.js` | `summarizeWan()`: day boundaries, last 24 h, several WAN groups, missing data |
| `test/unifiController.test.js` | the client: controller detection, paths, CSRF/cookies, API key, errors, timeout, IPv6 |

## Release flow

Changelog lives in `README.md` under the `### **WORK IN PROGRESS**` placeholder comment; `release-script` (config in `.releaseconfig.json`) moves it into `io-package.json` `common.news`. CI (`.github/workflows/test-and-release.yml`, ioBroker testing actions) type-checks, lints and runs `test:package`, then builds and runs `test:unit` and `test:integration` on Node 22/24/26 × Linux/Windows, and publishes to npm on version tags.
