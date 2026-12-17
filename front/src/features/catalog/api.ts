/** 读取设备型号与完整软件版本，构造报告导航树。 */
import { request } from '../../shared/api/client';
import type { CatalogModel, CatalogVersion, Page } from '../../shared/api/contracts';

export interface ModelNode extends CatalogModel { versions: CatalogVersion[] }
export interface SelectedVersion { version: CatalogVersion; model: ModelNode }

export async function loadCatalog(signal: AbortSignal): Promise<ModelNode[]> {
  const models = await request<Page<CatalogModel>>('/catalog/models', { signal });
  return Promise.all(models.items.map(async model => ({
    ...model,
    versions: (await request<Page<CatalogVersion>>(
      `/catalog/versions?model_code=${encodeURIComponent(model.model_code)}`, { signal },
    )).items,
  })));
}

export function flattenVersions(tree: ModelNode[]): SelectedVersion[] {
  return tree.flatMap(model => model.versions.map(version => ({ model, version })));
}
