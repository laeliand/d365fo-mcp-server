/**
 * create(objectType="data-entity"): refuses when a table with the same name already exists
 * in the model's metadata folder (D365FO does not allow a data entity and a table with the
 * same name in the X++ namespace).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { CallToolRequest } from '@modelcontextprotocol/sdk/types.js';
import { handleCreateD365File } from '../../src/tools/write/createD365File';

const { files } = vi.hoisted(() => ({ files: new Map<string, string>() }));

vi.mock('fs/promises', () => {
  const fsMock = {
    readFile: vi.fn(async (p: string) => {
      if (files.has(p)) return files.get(p)!;
      if (p.endsWith('.rnrproj')) return `<Project><ItemGroup /></Project>`;
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    }),
    writeFile: vi.fn(async (p: string, content: string) => { files.set(p, content); }),
    copyFile: vi.fn(async () => {}),
    mkdir: vi.fn(async () => {}),
    access: vi.fn(async (p: string) => {
      if (/^[A-Za-z]:[\\/]?$/.test(p) || p === '/') return;
      if (files.has(p)) return;
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    }),
    stat: vi.fn(async () => ({ isFile: () => true, isDirectory: () => false, size: 1024 })),
    readdir: vi.fn(async () => []),
    rename: vi.fn(async (from: string, to: string) => {
      const content = files.get(from);
      if (content === undefined) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      files.set(to, content);
      files.delete(from);
    }),
    rm: vi.fn(async (p: string) => { files.delete(p); }),
  };
  return { ...fsMock, default: fsMock };
});

vi.mock('../../src/bridge/bridgeAdapter', async (orig) => {
  const actual = await orig<typeof import('../../src/bridge/bridgeAdapter')>();
  return { ...actual, bridgeValidateAfterWrite: vi.fn(async () => null) };
});

vi.mock('../../src/utils/configManager', () => ({
  getConfigManager: vi.fn(() => ({
    ensureLoaded: vi.fn(async () => {}),
    getPackagePath: vi.fn(() => 'K:\\PackagesLocalDirectory'),
    getModelName: vi.fn(() => 'ContosoExt'),
    getWriteAnchorModel: vi.fn(() => 'ContosoExt'),
    getToolProjectSwitch: vi.fn(() => null),
    getPackageNameFromWorkspacePath: vi.fn(() => 'ContosoExt'),
    getProjectPath: vi.fn(async () => null),
    getSolutionPath: vi.fn(async () => null),
    getDevEnvironmentType: vi.fn(async () => 'traditional'),
    getCustomPackagesPath: vi.fn(async () => null),
    getMicrosoftPackagesPath: vi.fn(async () => null),
  })),
  fallbackPackagePath: vi.fn(() => 'C:\\AosService\\PackagesLocalDirectory'),
  extractModelFromFilePath: vi.fn(() => null),
}));

vi.mock('../../src/utils/packageResolver', () => ({
  PackageResolver: vi.fn().mockImplementation(() => ({
    resolve: vi.fn(async (modelName: string) => ({
      packageName: modelName, modelName, rootPath: 'K:\\PackagesLocalDirectory',
    })),
    resolveWithPackage: vi.fn((m: string, p: string) => ({
      packageName: p, modelName: m, rootPath: 'K:\\PackagesLocalDirectory',
    })),
  })),
}));

vi.mock('../../src/utils/modelClassifier', () => ({
  registerCustomModel: vi.fn(),
  isAsGivenNamingMode: vi.fn(() => false),
  resolveObjectPrefix: vi.fn(() => ''),
  applyObjectPrefix: vi.fn((name: string) => name),
  getObjectSuffix: vi.fn(() => ''),
  applyObjectSuffix: vi.fn((name: string) => name),
  getExtensionNamingStyle: vi.fn(() => 'prefix'),
  getExtensionClassNamingStyle: vi.fn(() => 'prefix'),
  isCustomModel: vi.fn(() => true),
  isStandardModel: vi.fn(() => false),
}));

beforeEach(() => {
  files.clear();
  vi.clearAllMocks();
});

const tableXml = `<?xml version="1.0" encoding="utf-8"?>
<AxTable xmlns:i="http://www.w3.org/2001/XMLSchema-instance">
  <Name>ContosoRentEquipmentInterface</Name>
</AxTable>`;

const req = (args: Record<string, unknown>): CallToolRequest => ({
  method: 'tools/call',
  params: { name: 'create_d365fo_file', arguments: args },
});

const minimalEntityXml = `<?xml version="1.0" encoding="utf-8"?>
<AxDataEntityView xmlns:i="http://www.w3.org/2001/XMLSchema-instance">
  <Name>ContosoRentEquipmentInterfaceEntity</Name>
  <SourceCode>
    <Declaration><![CDATA[
public class ContosoRentEquipmentInterfaceEntity extends common {}
]]></Declaration>
  </SourceCode>
</AxDataEntityView>`;

const createEntity = (objectName: string, xmlContent?: string) =>
  handleCreateD365File(req({
    objectType: 'data-entity',
    objectName,
    modelName: 'ContosoExt',
    packageName: 'ContosoExt',
    packagePath: 'K:\\PackagesLocalDirectory',
    addToProject: false,
    ...(xmlContent ? { xmlContent } : { properties: { label: '@ContosoExt:ContosoRentEquipmentInterface' } }),
  }), undefined as any);

describe('create data-entity: refuses when a table with the same name exists in the model', () => {
  it('returns an error and writes nothing when the entity name matches a table', async () => {
    // Simulate an existing table file in the model's AxTable folder.
    const tableFile = 'K:\\PackagesLocalDirectory\\ContosoExt\\ContosoExt\\AxTable\\ContosoRentEquipmentInterface.xml';
    files.set(tableFile, tableXml);

    const result = await createEntity('ContosoRentEquipmentInterface');

    expect(result.isError).toBe(true);
    const text = result.content[0].text as string;
    expect(text).toContain("A table named 'ContosoRentEquipmentInterface' already exists");
    expect(text).toContain('same X++ namespace');
    expect(text).toContain("'ContosoRentEquipmentInterfaceEntity'");

    // No entity file should have been written.
    const entityFiles = [...files.keys()].filter(p => /AxDataEntityView/.test(p));
    expect(entityFiles).toEqual([]);
  });

  it('succeeds when no table with the same name exists', async () => {
    const xml = minimalEntityXml.replace('ContosoRentEquipmentInterfaceEntity', 'ContosoRentEquipmentInterfaceEntity');
    const result = await createEntity('ContosoRentEquipmentInterfaceEntity', xml);

    expect(result.isError, result.content[0].text as string).toBeFalsy();
    const entityFiles = [...files.keys()].filter(p => /AxDataEntityView/.test(p));
    expect(entityFiles.length).toBeGreaterThan(0);
  });
});
