// _shared/cs-symbols.ts — nomes de símbolos e filtro de instrumentos cripto (sem dependências).
export const coinOf = (symbol: string) => symbol.replace(/USDT$/, '').replace(/USDC$/, '');

// Nome de moeda analisável: só letras, com prefixo multiplicador opcional da
// Bybit (1000PEPE, 10000SATS…). Fica de fora o resto com algarismos (SKYAI1…).
export const isScannableCoin = (coin: string) => /^(1000|10000|100000|1000000)?[A-Z]+$/.test(coin);

// Universo só cripto. A Bybit lista também perps de ações, ETFs, commodities e
// forex (instruments-info.symbolType = stock | ETF | commodity | forex). Os
// sinais do motor (funding, OI, cascatas) foram pensados para cripto, por isso
// só passam symbolType '' (cripto) e 'innovation' (cripto da zona de inovação),
// menos tokens lastreados em ativos reais ou estáveis, que vêm com tipo vazio.
export const NON_CRYPTO_BASES = new Set(['XAUT', 'PAXG', 'USDC', 'USDE', 'FDUSD', 'DAI', 'TUSD', 'USD1', 'PYUSD']);
export function isCryptoInstrument(symbolType: string | null | undefined, baseCoin: string): boolean {
  const t = (symbolType ?? '').trim();
  if (t !== '' && t !== 'innovation') return false;
  return !NON_CRYPTO_BASES.has(baseCoin.toUpperCase());
}
