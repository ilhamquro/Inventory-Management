import test from 'node:test';
import assert from 'node:assert/strict';
import { buildXlsxBytes } from './xlsxBuilder';

test('buildXlsxBytes creates a valid multi-sheet OOXML ZIP workbook with XML escaping', () => {
  const bytes = buildXlsxBytes([
    {
      name: 'Laporan Stok',
      headers: ['Kode', 'Nama', 'Stok'],
      rows: [
        ['BRG-001', 'Kertas & Amplop <A4>', 45],
        ['BRG-002', 'Tinta "Hitam"', 4],
      ],
    },
    {
      name: 'Ringkasan',
      headers: ['Metrik', 'Nilai'],
      rows: [['Total', 49]],
    },
  ]);

  // ZIP local header signature PK\x03\x04
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  assert.equal(bytes[2], 0x03);
  assert.equal(bytes[3], 0x04);

  const text = new TextDecoder().decode(bytes);
  assert.ok(text.includes('[Content_Types].xml'));
  assert.ok(text.includes('xl/worksheets/sheet1.xml'));
  assert.ok(text.includes('xl/worksheets/sheet2.xml'));
  assert.ok(text.includes('Kertas &amp; Amplop &lt;A4&gt;'));
  assert.ok(text.includes('<v>45</v>'));
});
