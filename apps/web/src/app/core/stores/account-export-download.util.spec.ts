import type { AccountDataExport } from '@covenant/shared';
import { createAccountFixture } from '../../testing/test-fixtures.spec-helper';
import { buildAccountExportFileName, downloadAccountExport } from './account-export-download.util';

function createExportFixture(username: string): AccountDataExport {
  return {
    exportedAt: '2026-12-17T00:00:00.000Z',
    account: { ...createAccountFixture(), username },
    oauthProviders: [],
    passkeys: [],
    characters: [],
    books: [],
    devkitThreads: [],
  };
}

describe('account export download', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds a lowercase file name with spaces collapsed into dashes', () => {
    expect(buildAccountExportFileName('  Kael   Norte ')).toBe('covenant-dados-kael-norte.json');
    expect(buildAccountExportFileName('KaelNorte')).toBe('covenant-dados-kaelnorte.json');
  });

  it('downloads the export as pretty JSON and releases the object URL', async () => {
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:covenant-export');
    const revokeUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this);
    });
    const data = createExportFixture('Kael Norte');

    downloadAccountExport(data);

    expect(clicked).toHaveLength(1);
    expect(clicked[0]?.download).toBe('covenant-dados-kael-norte.json');
    expect(clicked[0]?.href).toBe('blob:covenant-export');
    expect(clicked[0]?.isConnected).toBe(false);
    expect(revokeUrl).toHaveBeenCalledWith('blob:covenant-export');

    const blob = createUrl.mock.calls[0]?.[0] as Blob;
    expect(blob.type).toBe('application/json;charset=utf-8');
    expect(await blob.text()).toBe(JSON.stringify(data, null, 2));
  });
});
