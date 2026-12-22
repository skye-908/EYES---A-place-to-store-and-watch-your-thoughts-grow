import 'fake-indexeddb/auto';

// The interface follows the system language: the tests read the Chinese one.
Object.defineProperty(navigator, 'languages', { value: ['zh-TW'], configurable: true });
Object.defineProperty(navigator, 'language', { value: 'zh-TW', configurable: true });
