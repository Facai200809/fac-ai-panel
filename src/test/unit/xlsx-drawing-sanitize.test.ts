// xlsx-drawing-sanitize 单元测试：默认命名空间/图表 userShapes 的 drawing 会被替换为
// 合法空 drawing；合法 xdr:wsDr 与其余条目保持原样；解包失败时原样返回。
import { describe, it, expect } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import sanitizeXlsxDrawings from '@/components/f-artifact-preview/xlsx-drawing-sanitize';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const DEFAULT_NS_DRAWING =
  '<wsDr xmlns="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"><oneCellAnchor/></wsDr>';
const VALID_DRAWING =
  '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"><xdr:oneCellAnchor/></xdr:wsDr>';

function makeXlsx(entries: Record<string, string>): Blob {
  const zipped = zipSync(
    Object.fromEntries(Object.entries(entries).map(([name, text]) => [name, strToU8(text)])),
  );
  return new Blob([zipped], { type: XLSX_MIME });
}

async function unzipEntries(blob: Blob): Promise<Record<string, string>> {
  const entries = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  return Object.fromEntries(Object.entries(entries).map(([name, data]) => [name, strFromU8(data)]));
}

describe('sanitizeXlsxDrawings', () => {
  it('应把默认命名空间根标签的 drawing 替换为合法空 drawing，其余条目保持不变', async () => {
    const blob = makeXlsx({
      '[Content_Types].xml': '<Types/>',
      'xl/workbook.xml': '<workbook/>',
      'xl/drawings/drawing1.xml': DEFAULT_NS_DRAWING,
      'xl/drawings/drawing2.xml': VALID_DRAWING,
      'xl/drawings/_rels/drawing1.xml.rels': '<Relationships/>',
    });

    const out = await unzipEntries(await sanitizeXlsxDrawings(blob));

    expect(out['xl/drawings/drawing1.xml']).toContain('<xdr:wsDr');
    expect(out['xl/drawings/drawing1.xml']).not.toContain('oneCellAnchor');
    expect(out['xl/drawings/drawing2.xml']).toBe(VALID_DRAWING);
    expect(out['xl/drawings/_rels/drawing1.xml.rels']).toBe('<Relationships/>');
    expect(out['xl/workbook.xml']).toBe('<workbook/>');
  });

  it('应识别带 XML 声明与注释的默认命名空间根标签', async () => {
    const blob = makeXlsx({
      'xl/drawings/drawing1.xml': `<?xml version="1.0" encoding="UTF-8"?>\n<!-- c -->\n${DEFAULT_NS_DRAWING}`,
    });

    const out = await unzipEntries(await sanitizeXlsxDrawings(blob));

    expect(out['xl/drawings/drawing1.xml']).toContain('<xdr:wsDr');
  });

  it('应替换图表 userShapes 等非 wsDr 根标签的 drawing', async () => {
    const blob = makeXlsx({
      'xl/drawings/drawing1.xml':
        '<c:userShapes xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:relId>rId1</c:relId></c:userShapes>',
    });

    const out = await unzipEntries(await sanitizeXlsxDrawings(blob));

    expect(out['xl/drawings/drawing1.xml']).toContain('<xdr:wsDr');
  });

  it('所有 drawing 均合法时应原样返回（不重新打包）', async () => {
    const blob = makeXlsx({
      '[Content_Types].xml': '<Types/>',
      'xl/drawings/drawing1.xml': VALID_DRAWING,
    });

    expect(await sanitizeXlsxDrawings(blob)).toBe(blob);
  });

  it('非 zip 内容应原样返回', async () => {
    const blob = new Blob(['not a zip'], { type: XLSX_MIME });

    expect(await sanitizeXlsxDrawings(blob)).toBe(blob);
  });
});
