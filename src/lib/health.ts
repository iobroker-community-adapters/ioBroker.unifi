/**
 * What the adapter reports to the system health of admin 8.4 (message `getHealth`,
 * `common.supportedMessages.health`): only what the adapter knows itself. A finding is a condition, not an
 * event: it is reported as long as it is true, and admin drops it when it is no longer reported.
 */

type Languages = 'en' | 'de' | 'ru' | 'pt' | 'nl' | 'fr' | 'it' | 'es' | 'pl' | 'uk' | 'zh-cn';
type Texts = Record<Languages, string>;

/** One finding, as admin wants it */
export interface HealthFinding {
    check: string;
    severity: 'error' | 'warning' | 'info';
    lens?: 'running' | 'config' | 'devices' | 'security' | 'recovery' | 'tidy';
    subject?: string;
    title: Texts;
    message: Texts;
    link?: string;
}

/**
 * Why the controller did not accept the login at the last refresh:
 * `credentials` - wrong user or password, `apiKey` - invalid, expired or deleted API key,
 * `mfa` - the user needs a second factor, `blocked` - too many logins of the local user
 */
export type LoginProblem = 'credentials' | 'apiKey' | 'mfa' | 'blocked';

/** What the adapter knows, see {@link healthFindings} */
export interface HealthInput {
    /** The login failed at the last refresh, `null` once a refresh worked */
    loginProblem: LoginProblem | null;
}

const TEXTS: Record<string, Texts> = {
    loginRejectedTitle: {
        en: 'Logins that are rejected',
        de: 'Abgelehnte Anmeldungen',
        ru: 'Отклонённые входы',
        pt: 'Logins rejeitados',
        nl: 'Geweigerde aanmeldingen',
        fr: 'Connexions refusées',
        it: 'Accessi rifiutati',
        es: 'Inicios de sesión rechazados',
        pl: 'Odrzucone logowania',
        uk: 'Відхилені входи',
        'zh-cn': '被拒绝的登录',
    },
    credentials: {
        en: 'The UniFi controller rejects the user or the password of the unifi adapter',
        de: 'Der UniFi-Controller lehnt den Benutzer oder das Passwort des unifi-Adapters ab',
        ru: 'Контроллер UniFi отклоняет пользователя или пароль адаптера unifi',
        pt: 'O controlador UniFi rejeita o utilizador ou a palavra-passe do adaptador unifi',
        nl: 'De UniFi-controller weigert de gebruiker of het wachtwoord van de unifi-adapter',
        fr: "Le contrôleur UniFi refuse l'utilisateur ou le mot de passe de l'adaptateur unifi",
        it: "Il controller UniFi rifiuta l'utente o la password dell'adattatore unifi",
        es: 'El controlador UniFi rechaza el usuario o la contraseña del adaptador unifi',
        pl: 'Kontroler UniFi odrzuca użytkownika lub hasło adaptera unifi',
        uk: 'Контролер UniFi відхиляє користувача або пароль адаптера unifi',
        'zh-cn': 'UniFi 控制器拒绝了 unifi 适配器的用户名或密码',
    },
    apiKey: {
        en: 'The UniFi console rejects the API key of the unifi adapter: it is invalid, expired or deleted (new key: UniFi Network → Integrations)',
        de: 'Die UniFi-Konsole lehnt den API-Schlüssel des unifi-Adapters ab: er ist ungültig, abgelaufen oder gelöscht (neuer Schlüssel: UniFi Network → Integrations)',
        ru: 'Консоль UniFi отклоняет API-ключ адаптера unifi: он недействителен, истёк или удалён (новый ключ: UniFi Network → Integrations)',
        pt: 'A consola UniFi rejeita a chave de API do adaptador unifi: é inválida, expirou ou foi eliminada (nova chave: UniFi Network → Integrations)',
        nl: 'De UniFi-console weigert de API-sleutel van de unifi-adapter: deze is ongeldig, verlopen of verwijderd (nieuwe sleutel: UniFi Network → Integrations)',
        fr: "La console UniFi refuse la clé API de l'adaptateur unifi : elle est invalide, expirée ou supprimée (nouvelle clé : UniFi Network → Integrations)",
        it: "La console UniFi rifiuta la chiave API dell'adattatore unifi: non è valida, è scaduta o è stata eliminata (nuova chiave: UniFi Network → Integrations)",
        es: 'La consola UniFi rechaza la clave API del adaptador unifi: no es válida, ha caducado o se ha eliminado (nueva clave: UniFi Network → Integrations)',
        pl: 'Konsola UniFi odrzuca klucz API adaptera unifi: jest nieprawidłowy, wygasł lub został usunięty (nowy klucz: UniFi Network → Integrations)',
        uk: 'Консоль UniFi відхиляє API-ключ адаптера unifi: він недійсний, прострочений або видалений (новий ключ: UniFi Network → Integrations)',
        'zh-cn':
            'UniFi 控制台拒绝了 unifi 适配器的 API 密钥：密钥无效、已过期或已被删除（新密钥：UniFi Network → Integrations）',
    },
    mfa: {
        en: 'The user of the unifi adapter needs a second factor (2FA/MFA), which the adapter does not support: use a local user of the console or an API key',
        de: 'Der Benutzer des unifi-Adapters braucht einen zweiten Faktor (2FA/MFA), den der Adapter nicht unterstützt: einen lokalen Benutzer der Konsole oder einen API-Schlüssel verwenden',
        ru: 'Пользователю адаптера unifi нужен второй фактор (2FA/MFA), который адаптер не поддерживает: используйте локального пользователя консоли или API-ключ',
        pt: 'O utilizador do adaptador unifi precisa de um segundo fator (2FA/MFA), que o adaptador não suporta: use um utilizador local da consola ou uma chave de API',
        nl: 'De gebruiker van de unifi-adapter heeft een tweede factor (2FA/MFA) nodig, die de adapter niet ondersteunt: gebruik een lokale gebruiker van de console of een API-sleutel',
        fr: "L'utilisateur de l'adaptateur unifi exige un second facteur (2FA/MFA), que l'adaptateur ne prend pas en charge : utilisez un utilisateur local de la console ou une clé API",
        it: "L'utente dell'adattatore unifi richiede un secondo fattore (2FA/MFA), che l'adattatore non supporta: usa un utente locale della console o una chiave API",
        es: 'El usuario del adaptador unifi necesita un segundo factor (2FA/MFA), que el adaptador no admite: use un usuario local de la consola o una clave API',
        pl: 'Użytkownik adaptera unifi wymaga drugiego składnika (2FA/MFA), którego adapter nie obsługuje: użyj lokalnego użytkownika konsoli lub klucza API',
        uk: 'Користувачу адаптера unifi потрібен другий фактор (2FA/MFA), який адаптер не підтримує: використайте локального користувача консолі або API-ключ',
        'zh-cn': 'unifi 适配器的用户需要第二重验证（2FA/MFA），而适配器不支持：请使用控制台的本地用户或 API 密钥',
    },
    loginBlockedTitle: {
        en: 'Logins that are blocked for now',
        de: 'Vorübergehend gesperrte Anmeldungen',
        ru: 'Временно заблокированные входы',
        pt: 'Logins bloqueados temporariamente',
        nl: 'Tijdelijk geblokkeerde aanmeldingen',
        fr: 'Connexions bloquées temporairement',
        it: 'Accessi bloccati temporaneamente',
        es: 'Inicios de sesión bloqueados temporalmente',
        pl: 'Tymczasowo zablokowane logowania',
        uk: 'Тимчасово заблоковані входи',
        'zh-cn': '暂时被阻止的登录',
    },
    blocked: {
        en: 'The UniFi console blocks the login of the unifi adapter for now (too many logins): maybe another system uses the same user; with an API key this does not happen',
        de: 'Die UniFi-Konsole sperrt die Anmeldung des unifi-Adapters vorübergehend (zu viele Anmeldungen): vielleicht nutzt ein anderes System denselben Benutzer; mit einem API-Schlüssel passiert das nicht',
        ru: 'Консоль UniFi временно блокирует вход адаптера unifi (слишком много входов): возможно, другая система использует того же пользователя; с API-ключом такого не бывает',
        pt: 'A consola UniFi bloqueia temporariamente o login do adaptador unifi (demasiados logins): talvez outro sistema use o mesmo utilizador; com uma chave de API isto não acontece',
        nl: 'De UniFi-console blokkeert de aanmelding van de unifi-adapter tijdelijk (te veel aanmeldingen): misschien gebruikt een ander systeem dezelfde gebruiker; met een API-sleutel gebeurt dit niet',
        fr: "La console UniFi bloque temporairement la connexion de l'adaptateur unifi (trop de connexions) : un autre système utilise peut-être le même utilisateur ; avec une clé API, cela n'arrive pas",
        it: "La console UniFi blocca temporaneamente l'accesso dell'adattatore unifi (troppi accessi): forse un altro sistema usa lo stesso utente; con una chiave API non succede",
        es: 'La consola UniFi bloquea temporalmente el inicio de sesión del adaptador unifi (demasiados intentos): quizá otro sistema usa el mismo usuario; con una clave API no ocurre',
        pl: 'Konsola UniFi tymczasowo blokuje logowanie adaptera unifi (zbyt wiele logowań): być może inny system używa tego samego użytkownika; z kluczem API tak się nie dzieje',
        uk: 'Консоль UniFi тимчасово блокує вхід адаптера unifi (забагато входів): можливо, інша система використовує того самого користувача; з API-ключем такого не буває',
        'zh-cn':
            'UniFi 控制台暂时阻止了 unifi 适配器的登录（登录次数过多）：可能有其他系统在使用同一用户；使用 API 密钥则不会出现这种情况',
    },
};

/**
 * The findings of the adapter now
 *
 * @param input what the adapter knows
 */
export function healthFindings(input: HealthInput): HealthFinding[] {
    const findings: HealthFinding[] = [];
    // the login is set in the settings of the instance: admin links there without a link
    if (input.loginProblem === 'blocked') {
        findings.push({
            check: 'loginBlocked',
            severity: 'warning',
            lens: 'config',
            title: TEXTS.loginBlockedTitle,
            message: TEXTS.blocked,
        });
    } else if (input.loginProblem) {
        findings.push({
            check: 'loginRejected',
            severity: 'error',
            lens: 'config',
            title: TEXTS.loginRejectedTitle,
            message: TEXTS[input.loginProblem],
        });
    }
    return findings;
}
