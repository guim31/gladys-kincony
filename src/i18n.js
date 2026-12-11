// -----------------------------------------------------------------------------
// Every text the code shows to the user, in the four languages of the Gladys
// interface (en, fr, de, es). German says "du", Spanish says "usted".
// test/i18n.test.js checks that each one exists in all four, is not empty
// and fits where it is shown, and that no other source file writes a text.
//
// Vocabulary taken from the Gladys interface (front/src/config/i18n). Brand
// names are not translated.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

/** The text of one language, English when it is missing. */
export function pick(text, language) {
  return text?.[language] ?? text?.en ?? '';
}

/** A multi-language object built by one function per language. */
export function localize(build) {
  return Object.fromEntries(LANGUAGES.map((language) => [language, build(language)]));
}

/** Decimal number in the conventions of a language, without thousands separator. */
export function formatNumber(value, digits, language) {
  const text = Number(value).toFixed(digits);
  return language === 'en' ? text : text.replace('.', ',');
}

// --- Device and feature names (frozen by Gladys when the device is created) ---

export const DEVICE_NAMES = {
  /** A relay of a board ("KinCony", "KinCony 2"...). */
  relay: (board, id) => ({
    en: `${board} relay ${id}`,
    fr: `${board} relais ${id}`,
    de: `${board} Relais ${id}`,
    es: `${board} relé ${id}`,
  }),
  input: (board, id) => ({
    en: `${board} input ${id}`,
    fr: `${board} entrée ${id}`,
    de: `${board} Eingang ${id}`,
    es: `${board} entrada ${id}`,
  }),
  analog: (board, id) => ({
    en: `${board} analog input ${id}`,
    fr: `${board} entrée analogique ${id}`,
    de: `${board} Analogeingang ${id}`,
    es: `${board} entrada analógica ${id}`,
  }),
};

export const FEATURE_NAMES = {
  state: { en: 'Relay', fr: 'Relais', de: 'Relais', es: 'Relé' },
  input: { en: 'Input', fr: 'Entrée', de: 'Eingang', es: 'Entrada' },
  voltage: { en: 'Voltage', fr: 'Tension', de: 'Spannung', es: 'Tensión' },
};

// --- Relay and input states, commands (widget, 24 characters at most) ---

export const STATE_TEXT = {
  on: { en: 'On', fr: 'Allumé', de: 'Ein', es: 'Encendido' },
  off: { en: 'Off', fr: 'Éteint', de: 'Aus', es: 'Apagado' },
  active: { en: 'Triggered', fr: 'Déclenchée', de: 'Ausgelöst', es: 'Activada' },
  idle: { en: 'Idle', fr: 'Au repos', de: 'In Ruhe', es: 'En reposo' },
};

export const COMMAND_TEXT = {
  on: { en: 'Switch on', fr: 'Allumer', de: 'Einschalten', es: 'Encender' },
  off: { en: 'Switch off', fr: 'Éteindre', de: 'Ausschalten', es: 'Apagar' },
  pulse: { en: 'Pulse', fr: 'Impulsion', de: 'Impuls', es: 'Impulso' },
};

// --- Widget ---

export const WIDGET_TEXT = {
  control: {
    en: 'Control a relay',
    fr: 'Piloter un relais',
    de: 'Relais steuern',
    es: 'Controlar un relé',
  },
  relay: { en: 'Relay', fr: 'Relais', de: 'Relais', es: 'Relé' },
  command: { en: 'Command', fr: 'Commande', de: 'Befehl', es: 'Orden' },
  duration: {
    en: 'Pulse length (s)',
    fr: "Durée d'impulsion (s)",
    de: 'Impulsdauer (s)',
    es: 'Duración (s)',
  },
  unreachable: {
    en: 'Not answering',
    fr: 'Ne répond pas',
    de: 'Antwortet nicht',
    es: 'No responde',
  },
};

export const WIDGET_MESSAGES = {
  notConfigured: {
    en: 'Enter the address of your KinCony board in the configuration of the integration.',
    fr: "Saisissez l'adresse de votre carte KinCony dans la configuration de l'intégration.",
    de: 'Gib die Adresse deiner KinCony-Karte in der Konfiguration der Integration ein.',
    es: 'Introduzca la dirección de su placa KinCony en la configuración de la integración.',
  },
  noData: {
    en: 'No reading from the KinCony board yet.',
    fr: 'Pas encore de lecture de la carte KinCony.',
    de: 'Noch keine Werte von der KinCony-Karte.',
    es: 'Todavía no hay lecturas de la placa KinCony.',
  },
};

// --- Errors of a board (connection status, test, actions) ---

export const ERROR_TEXT = {
  unreachable: {
    en: 'no connection: check its address, that it is powered and in TCP server mode (port 4196)',
    fr: "pas de connexion : vérifiez son adresse, qu'elle est alimentée et en mode serveur TCP (port 4196)",
    de: 'keine Verbindung: Prüfe Adresse, Stromversorgung und den TCP-Server-Modus (Port 4196)',
    es: 'sin conexión: compruebe su dirección, que esté alimentada y en modo servidor TCP (puerto 4196)',
  },
  no_answer: {
    en: 'connected but no answer: check that it speaks the KinCony text protocol',
    fr: 'connectée mais sans réponse : vérifiez qu’elle parle le protocole texte KinCony',
    de: 'verbunden, aber keine Antwort: Prüfe, ob sie das KinCony-Textprotokoll spricht',
    es: 'conectada pero sin respuesta: compruebe que use el protocolo de texto KinCony',
  },
  refused: {
    en: 'the board answered ERROR',
    fr: 'la carte a répondu ERROR',
    de: 'die Karte hat ERROR geantwortet',
    es: 'la placa respondió ERROR',
  },
  channels: {
    en: 'fewer channels than configured: check the numbers of relays and inputs',
    fr: "moins de voies que configuré : vérifiez les nombres de relais et d'entrées",
    de: 'weniger Kanäle als eingestellt: Prüfe die Anzahl der Relais und Eingänge',
    es: 'menos canales que los configurados: compruebe el número de relés y entradas',
  },
};

/** "<name>: <text>", with the colon of the language (a space before it in French). */
export const labelled = (name, text, language) =>
  `${name}${language === 'fr' ? ' : ' : ': '}${text}`;

/** A multi-language "<name>: <error>". */
export const errorOf = (name, kind) =>
  localize((language) =>
    labelled(name, pick(ERROR_TEXT[kind] ?? ERROR_TEXT.refused, language), language),
  );

// --- Connection status, test and action messages ---

export const MESSAGES = {
  notConfigured: {
    en: 'Enter the address of your KinCony board in the configuration.',
    fr: "Saisissez l'adresse de votre carte KinCony dans la configuration.",
    de: 'Gib die Adresse deiner KinCony-Karte in der Konfiguration ein.',
    es: 'Introduzca la dirección de su placa KinCony en la configuración.',
  },
  invalidHost: {
    en: 'A board address is not valid: type its IP address, e.g. 192.168.1.200 or 192.168.1.200:4196.',
    fr: "Une adresse de carte n'est pas valide : saisissez son adresse IP, par ex. 192.168.1.200 ou 192.168.1.200:4196.",
    de: 'Eine Kartenadresse ist ungültig: Gib die IP-Adresse ein, z. B. 192.168.1.200 oder 192.168.1.200:4196.',
    es: 'Una dirección de placa no es válida: introduzca su dirección IP, p. ej. 192.168.1.200 o 192.168.1.200:4196.',
  },
  /** "Test the connection": one line per board. */
  found: ({ name, relays, inputs, analog }) =>
    localize((language) =>
      labelled(
        name,
        {
          en: `OK, ${relays} relay(s), ${inputs} input(s), ${analog} analog input(s)`,
          fr: `OK, ${relays} relais, ${inputs} entrée(s), ${analog} entrée(s) analogique(s)`,
          de: `OK, ${relays} Relais, ${inputs} Eingang/Eingänge, ${analog} Analogeingang/-eingänge`,
          es: `OK, ${relays} relé(s), ${inputs} entrada(s), ${analog} entrada(s) analógica(s)`,
        }[language],
        language,
      ),
    ),
  unknownRelay: {
    en: 'Choose a relay of a KinCony board (not an input).',
    fr: "Choisissez un relais d'une carte KinCony (pas une entrée).",
    de: 'Wähle ein Relais einer KinCony-Karte (keinen Eingang).',
    es: 'Elija un relé de una placa KinCony (no una entrada).',
  },
  unknownCommand: {
    en: 'Unknown command: choose switch on, switch off or pulse.',
    fr: 'Commande inconnue : choisissez allumer, éteindre ou impulsion.',
    de: 'Unbekannter Befehl: Wähle Einschalten, Ausschalten oder Impuls.',
    es: 'Orden desconocida: elija encender, apagar o impulso.',
  },
  invalidDuration: {
    en: 'The pulse length must be a whole number of seconds, from 1 to 3600.',
    fr: "La durée d'impulsion doit être un nombre entier de secondes, de 1 à 3600.",
    de: 'Die Impulsdauer muss eine ganze Zahl von Sekunden sein, von 1 bis 3600.',
    es: 'La duración del impulso debe ser un número entero de segundos, de 1 a 3600.',
  },
  commandFailed: (name, error) =>
    localize((language) =>
      labelled(
        name,
        {
          en: 'command not applied, ',
          fr: 'commande non appliquée, ',
          de: 'Befehl nicht ausgeführt, ',
          es: 'orden no aplicada, ',
        }[language] + pick(ERROR_TEXT[error] ?? ERROR_TEXT.refused, language),
        language,
      ),
    ),
  stopping: {
    en: 'The integration is stopping: try again in a moment.',
    fr: "L'intégration s'arrête : réessayez dans un instant.",
    de: 'Die Integration wird beendet: Versuche es gleich noch einmal.',
    es: 'La integración se está deteniendo: inténtelo de nuevo en un momento.',
  },
  notConfirmed: (name) => ({
    en: `${name}: the board did not confirm the new state.`,
    fr: `${name} : la carte n'a pas confirmé le nouvel état.`,
    de: `${name}: Die Karte hat den neuen Zustand nicht bestätigt.`,
    es: `${name}: la placa no confirmó el nuevo estado.`,
  }),
  done: (name, command, seconds) =>
    ({
      on: {
        en: `${name} switched on.`,
        fr: `${name} allumé.`,
        de: `${name} eingeschaltet.`,
        es: `${name} encendido.`,
      },
      off: {
        en: `${name} switched off.`,
        fr: `${name} éteint.`,
        de: `${name} ausgeschaltet.`,
        es: `${name} apagado.`,
      },
      pulse: {
        en: `${name} on for ${seconds} s.`,
        fr: `${name} allumé pendant ${seconds} s.`,
        de: `${name} für ${seconds} s eingeschaltet.`,
        es: `${name} encendido durante ${seconds} s.`,
      },
    })[command],
};
