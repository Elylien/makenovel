// The main process retains the reviewed proposal; the renderer cannot supply commit bytes.
class WorkbenchSession {
  constructor(run) { this.run = run; this.proposal = null; this.validatedHash = null; this.clearAssetPlan(); this.busy = false; this.epoch = 0; this.committing = false; }
  clearAssetPlan() { this.assetPlan = null; this.assetReport = null; }
  assertCurrent(epoch) {
    if (epoch !== this.epoch) throw Object.assign(new Error('已切换当前内容，旧操作结果已取消。'), { code: 'WORKBENCH_DISCARDED' });
  }
  async perform(action, value) {
    // Navigation cancels pending reads and proposal preparation, but never claims
    // to cancel a write after the transaction has started.
    if (action === 'discard') {
      if (this.committing) throw Object.assign(new Error('提案正在提交，请等待结果后切换。'), { code: 'WORKBENCH_COMMITTING' });
      this.epoch++; this.proposal = null; this.validatedHash = null; this.clearAssetPlan();
      return { discarded: true };
    }
    if (this.busy) throw new Error('操作正在进行，请稍候。');
    this.busy = true;
    const epoch = this.epoch;
    const runCurrent = async (name, input) => {
      const result = await this.run(name, input);
      this.assertCurrent(epoch);
      return result;
    };
    try {
      if (['projects', 'source', 'scenes', 'inspect', 'search-story', 'asset-references', 'asset-catalog', 'run-story'].includes(action)) return await runCurrent(action, value);
      if (action === 'asset-cancel') { this.clearAssetPlan(); return { cancelled: true }; }
      if (action === 'asset-preview') {
        this.clearAssetPlan();
        // Capture the complete mapping before crossing the process boundary.
        const input = JSON.parse(JSON.stringify(value));
        const report = await runCurrent(action, input);
        this.assetReport = report;
        if (report.canCommit) this.assetPlan = { input, hash: report.planHash,
          destination: report.destination, count: report.mappings?.length, kind: report.kind,
          files: report.files?.map(file => file.path) ?? [] };
        return report;
      }
      if (action === 'asset-commit') {
        const plan = this.assetPlan;
        if (!plan || value?.planHash !== plan.hash) throw new Error('请重新预览本次素材更改。');
        this.clearAssetPlan();
        this.committing = true;
        if (plan.destination) this.validatedHash = null;
        return await runCurrent(action, { ...plan.input, expectedPlanHash: plan.hash });
      }
      if (action === 'propose' || action === 'import') {
        this.proposal = null; this.validatedHash = null;
        const candidate = action === 'import' ? JSON.parse(JSON.stringify(value)) : await runCurrent('propose', value);
        const review = await runCurrent('review', candidate);
        this.proposal = candidate;
        return review;
      }
      if (action === 'validate') {
        this.validatedHash = null;
        if (!this.proposal) throw new Error('请先生成或打开提案。');
        const result = await runCurrent('validate', this.proposal);
        if (result.valid && result.proposalHash === this.proposal.proposalHash) this.validatedHash = result.proposalHash;
        else if (result.valid) throw new Error('校验结果不属于当前提案，请重新准备。');
        return result;
      }
      if (action === 'commit') {
        if (!this.proposal || !this.validatedHash || this.validatedHash !== this.proposal.proposalHash) throw new Error('请先校验当前提案。');
        const hash = this.validatedHash; this.validatedHash = null;
        this.committing = true;
        const result = await runCurrent('commit', { proposal: this.proposal, hash });
        this.clearAssetPlan();
        this.proposal = null;
        return result;
      }
      throw new Error('未知创作工具操作。');
    } finally { this.busy = false; this.committing = false; }
  }
}
module.exports = { WorkbenchSession };
