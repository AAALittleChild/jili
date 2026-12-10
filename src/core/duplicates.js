/**
 * 重复文件检测：先按大小分桶，再对同尺寸文件算内容哈希。
 *
 * 只做「先按大小筛」这一步能省掉绝大多数哈希计算——
 * 大小不同的文件不可能是同一份内容。
 *
 * 哈希函数由调用方注入（浏览器用 crypto.subtle，测试里用假实现），
 * 这样这段逻辑不依赖任何运行环境，可以在 Node 里完整测。
 */

/**
 * @param {object[]} files 文件记录（至少含 id / name / sizeKB）
 * @param {(file:object)=>Promise<string>|string} hashOf 计算内容哈希；抛错表示该文件读不了
 * @param {{minSizeKB?:number}} [options]
 * @returns {Promise<{groups:object[], totalWastedKB:number, checkedFiles:number, skippedFiles:number}>}
 */
export async function findDuplicates(files, hashOf, options = {}) {
  const list = Array.isArray(files) ? files : [];
  const minSizeKB = Number(options.minSizeKB ?? 1);

  const bySize = new Map();
  for (const file of list) {
    const size = Number(file?.sizeKB ?? 0);
    if (size < minSizeKB) continue;
    if (!bySize.has(size)) bySize.set(size, []);
    bySize.get(size).push(file);
  }

  const groups = [];
  let checkedFiles = 0;
  let skippedFiles = 0;

  for (const [sizeKB, candidates] of bySize) {
    // 同尺寸只有一个文件的，不可能重复，连哈希都不用算
    if (candidates.length < 2) continue;

    const byHash = new Map();
    for (const file of candidates) {
      checkedFiles += 1;
      let hash = null;
      try {
        hash = await hashOf(file);
      } catch {
        skippedFiles += 1;
        continue;
      }
      if (!hash) {
        skippedFiles += 1;
        continue;
      }
      if (!byHash.has(hash)) byHash.set(hash, []);
      byHash.get(hash).push(file);
    }

    for (const [hash, same] of byHash) {
      if (same.length < 2) continue;
      groups.push({
        hash,
        sizeKB,
        files: same,
        wastedKB: sizeKB * (same.length - 1),
      });
    }
  }

  groups.sort((a, b) => b.wastedKB - a.wastedKB);

  return {
    groups,
    totalWastedKB: groups.reduce((sum, group) => sum + group.wastedKB, 0),
    checkedFiles,
    skippedFiles,
  };
}
