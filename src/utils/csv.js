// Utilitários de CSV: geração e leitura com separador ponto e vírgula e BOM UTF-8.

const SEPARATOR = ';';
const BOM = '\uFEFF';

/**
 * Escapa um valor para uma célula CSV.
 * Também neutraliza fórmulas (CSV injection) prefixando com apóstrofo
 * valores textuais iniciados por =, +, - (não numéricos), @ ou tabulação.
 */
function escapeCell(value) {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text) && Number.isNaN(Number(text))) {
    text = "'" + text;
  }
  if (/[";\r\n]/.test(text)) {
    text = '"' + text.replace(/"/g, '""') + '"';
  }
  return text;
}

/**
 * Gera o texto CSV.
 * @param {string[]} headers cabeçalhos das colunas
 * @param {Array<Array<any>>} rows linhas (arrays na ordem dos cabeçalhos)
 * @returns {string} CSV com BOM, separado por ponto e vírgula
 */
function toCsv(headers, rows) {
  const lines = [];
  lines.push((headers || []).map(escapeCell).join(SEPARATOR));
  for (const row of rows || []) {
    lines.push(row.map(escapeCell).join(SEPARATOR));
  }
  return BOM + lines.join('\r\n') + '\r\n';
}

/**
 * Lê texto CSV e devolve array de objetos, usando a primeira linha como cabeçalho.
 * Aceita BOM, separador ; (ou , se o cabeçalho não tiver ;), aspas e quebras de linha.
 * Cada objeto recebe também a propriedade não enumerável __line (número da linha no arquivo).
 */
function parseCsv(text) {
  if (typeof text !== 'string') return [];
  let src = text.charAt(0) === BOM ? text.slice(1) : text;
  if (!src.trim()) return [];

  const firstLine = src.split(/\r?\n/)[0];
  const sep = firstLine.includes(';') || !firstLine.includes(',') ? SEPARATOR : ',';

  const records = []; // { cells, line }
  let cells = [];
  let cell = '';
  let inQuotes = false;
  let line = 1;
  let startLine = 1;

  const endRecord = () => {
    cells.push(cell);
    cell = '';
    if (!(cells.length === 1 && cells[0].trim() === '')) {
      records.push({ cells, line: startLine });
    }
    cells = [];
  };

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === '\n') line++;
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === sep) {
      cells.push(cell);
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      endRecord();
      line++;
      startLine = line;
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || cells.length > 0) endRecord();

  if (records.length === 0) return [];
  const headers = records[0].cells.map((h) => h.trim());
  return records.slice(1).map((rec) => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = rec.cells[idx] !== undefined ? rec.cells[idx].trim() : '';
    });
    Object.defineProperty(obj, '__line', { value: rec.line, enumerable: false });
    return obj;
  });
}

/**
 * Gera nome de arquivo no formato prefix_AAAAMMDD_HHMMSS.csv (hora local).
 */
function timestampName(prefix, date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  const d = `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}`;
  const t = `${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
  return `${prefix}_${d}_${t}.csv`;
}

module.exports = { toCsv, parseCsv, timestampName };
