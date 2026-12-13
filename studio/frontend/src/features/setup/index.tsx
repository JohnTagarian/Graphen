/* Setup: save a candidate configuration, test the provider explicitly, then initialize. Layout restyle only (Sprint 4, D1). */
import {useEffect, useState} from 'react';
import {api, submit, type Job} from '../../api';
import {JobView} from '../../JobView';
import type {Status} from '../../App';
import {StatusBadge, SuggestInput, type Suggestion} from '../../ui';
import './setup.css';

/** Well-known OpenAI-style endpoints. Suggestions only: any URL can be typed. */
const BASE_URLS: Record<string, Suggestion[]> = {
  openrouter: [{value: 'https://openrouter.ai/api/v1', detail: 'OpenRouter'}],
  openai: [{value: 'https://api.openai.com/v1', detail: 'OpenAI'}],
  'openai-compatible': [
    {value: 'http://localhost:11434/v1', detail: 'Ollama (local)'},
    {value: 'http://localhost:1234/v1', detail: 'LM Studio (local)'},
    {value: 'http://localhost:8000/v1', detail: 'vLLM (local)'},
  ],
};
/** Embedding presets with a pinned revision and known dimension; choosing one fills all three fields. */
const EMBEDDING_PRESETS = [
  {model: 'BAAI/bge-base-en-v1.5', revision: 'a5beb1e3e68b9ab74eb54cfd186867f64f240e1a', dimension: 768, normalize: true, detail: 'default · 768 dimensions · English'},
];

export function Setup({status}: {status: Status}) {
  const [name, setName] = useState(status.name), [provider, setProvider] = useState('openrouter'), [model, setModel] = useState(''), [base, setBase] = useState('https://openrouter.ai/api/v1'), [key, setKey] = useState('');
  const [embedding, setEmbedding] = useState({model: 'BAAI/bge-base-en-v1.5', revision: 'a5beb1e3e68b9ab74eb54cfd186867f64f240e1a', dimension: 768, normalize: true, device: 'cpu'});
  const [keyGeneration, setKeyGeneration] = useState(status.active_generation ?? '');
  const [candidate, setCandidate] = useState(''), [tested, setTested] = useState(false), [allowCost, setAllowCost] = useState(false), [chunkOnly, setChunkOnly] = useState(false), [reuse, setReuse] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [job, setJob] = useState<{id: string, kind: string}>();
  useEffect(() => {
    let active = true;
    type Public = {candidate_id: string, name: string, embedding: typeof embedding, llm: null | {provider: string, model: string, base_url: string, key_configured?: boolean}, provider_tested?: boolean};
    void api.request<{active: Public | null, recovery_candidate?: Public | null}>('/settings').then(value => {
      const s = value.active ?? value.recovery_candidate;
      if (!active || !s) return;
      setName(s.name); setEmbedding(s.embedding); setKeyGeneration(s.candidate_id);
      if (s.llm) { setProvider(s.llm.provider); setModel(s.llm.model); setBase(s.llm.base_url ?? ''); } else setChunkOnly(true);
      if (!value.active) { setCandidate(s.candidate_id); setTested(!!s.provider_tested); setReuse(!!s.llm?.key_configured); }
    }).catch(e => setError(String(e)));
    return () => { active = false; setKey(''); };
  }, []);
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const value = await api.request<{candidate_id: string}>('/settings/candidates', {method: 'POST', body: JSON.stringify({name, embedding, llm: chunkOnly ? null : {provider, model, base_url: base || null, ...(reuse ? {reuse_key_from_generation: keyGeneration} : {api_key: key})}})});
      setCandidate(value.candidate_id); setTested(false); setJob(undefined);
    } catch (e) { setError(String(e)); } finally { setKey(''); setBusy(false); }
  }
  async function run(kind: string) {
    setBusy(true); setError('');
    try { const value = await submit<{job_id: string}>(kind === 'provider_test' ? '/provider-tests' : '/setup', {candidate_id: candidate}); setJob({id: value.job_id, kind}); }
    catch (e) { setError(String(e)); } finally { setBusy(false); }
  }
  function update(value: Job) { if (job?.kind === 'provider_test' && value.state === 'completed') setTested(true); }
  const steps = [
    {label: 'Save candidate', state: candidate ? 'done' : 'current'},
    {label: 'Test provider', state: chunkOnly ? 'skipped' : tested ? 'done' : candidate ? 'current' : 'todo'},
    {label: 'Initialize', state: status.setup_state === 'ready' && !candidate ? 'done' : candidate && (chunkOnly || tested) ? 'current' : 'todo'},
  ];
  const stepText: Record<string, string> = {done: 'done', current: 'next', todo: 'waiting', skipped: 'not needed'};

  return <div className="page set-page">
    <p className="lead">Save settings, explicitly test your provider, then initialize. The embedding identity is pinned before SDK setup.</p>
    <ol className="set-progress" aria-label="Setup progress">
      {steps.map(step => <li key={step.label} data-state={step.state} aria-current={step.state === 'current' ? 'step' : undefined}>
        <span>{step.label}</span><span className="set-progress-state">{stepText[step.state]}</span>
      </li>)}
    </ol>
    <form onSubmit={save} onChange={() => { setCandidate(''); setTested(false); }}>
      <section className="section set-section">
        <div className="set-intro"><h2>Workspace</h2><p>The name shown in the sidebar and exported SDK bundles.</p></div>
        <div className="set-fields"><label>Workspace name<input value={name} onChange={e => setName(e.target.value)} required/></label></div>
      </section>
      <section className="section set-section">
        <div className="set-intro"><h2>Language model</h2><p>Extraction and answers use this provider. Keys are write-only and stay on this machine.</p></div>
        <div className="set-fields">
          <label><input type="checkbox" checked={chunkOnly} onChange={e => setChunkOnly(e.target.checked)}/> Chunk-only configuration, without a provider</label>
          {chunkOnly ? <p className="muted">New document extraction and answer generation require a provider. This option is useful for retrieval from an already populated corpus.</p> : <>
            <div className="row">
              <label>Provider<select value={provider} onChange={e => { setProvider(e.target.value); setBase(e.target.value === 'openrouter' ? 'https://openrouter.ai/api/v1' : ''); }}>
                <option value="openrouter">OpenRouter</option><option value="openai">OpenAI</option><option value="openai-compatible">OpenAI compatible</option>
              </select></label>
              <label>Model ID<input value={model} onChange={e => setModel(e.target.value)} placeholder="Your provider model ID" required/></label>
            </div>
            <SuggestInput label="Base URL" listLabel="Known endpoints" type="url" inputMode="url" spellCheck={false} value={base}
              onValueChange={value => { setBase(value); setCandidate(''); setTested(false); }} suggestions={BASE_URLS[provider] ?? []}/>
            {keyGeneration && <label><input type="checkbox" checked={reuse} onChange={e => setReuse(e.target.checked)}/> Reuse key from loaded settings</label>}
            {!reuse && <label>API key<input type="password" autoComplete="off" value={key} onChange={e => setKey(e.target.value)} required/></label>}
          </>}
        </div>
      </section>
      <section className="section set-section">
        <div className="set-intro"><h2>Embedding model</h2><p>Default BGE model is intended for English. Choose a model suitable for your documents before initializing. CPU only.</p></div>
        <div className="set-fields">
          {status.embedding_pinned && <p className="notice set-locked">Embedding identity locked for this installation</p>}
          <SuggestInput label="Embedding model" listLabel="Embedding presets" value={embedding.model} disabled={status.embedding_pinned} required spellCheck={false}
            onValueChange={value => { setEmbedding(current => ({...current, model: value})); setCandidate(''); setTested(false); }}
            suggestions={EMBEDDING_PRESETS.map(preset => ({value: preset.model, detail: preset.detail}))}
            onPick={item => { const preset = EMBEDDING_PRESETS.find(entry => entry.model === item.value); if (preset) setEmbedding(current => ({...current, model: preset.model, revision: preset.revision, dimension: preset.dimension, normalize: preset.normalize})); }}/>
          <div className="row">
            <label>Revision<input value={embedding.revision} disabled={status.embedding_pinned} onChange={e => setEmbedding({...embedding, revision: e.target.value})} required/></label>
            <label className="set-narrow">Dimension<input type="number" min={1} max={4096} value={embedding.dimension} disabled={status.embedding_pinned} onChange={e => setEmbedding({...embedding, dimension: Number(e.target.value)})}/></label>
          </div>
          <label><input type="checkbox" checked={embedding.normalize} disabled={status.embedding_pinned} onChange={e => setEmbedding({...embedding, normalize: e.target.checked})}/> Normalize vectors</label>
        </div>
      </section>
      <div className="set-actions"><button disabled={busy} type="submit">Save candidate</button></div>
    </form>

    {candidate && <section className="section set-section">
      <div className="set-intro"><h2>Candidate saved</h2><p>Nothing changes until you initialize. Editing any field above discards this candidate.</p></div>
      <div className="set-fields">
        <p className="small">Candidate <code>{candidate}</code></p>
        {!chunkOnly && <div className="cluster">
          <label><input type="checkbox" checked={allowCost} onChange={e => setAllowCost(e.target.checked)}/> Allow a small provider request (may incur cost)</label>
          <button type="button" disabled={busy || !allowCost} onClick={() => void run('provider_test')}>Test provider</button>
        </div>}
        {tested && <p className="set-passed">Provider test passed for this candidate.</p>}
        <div className="cluster"><button type="button" className="primary" disabled={busy || (!chunkOnly && !tested)} onClick={() => void run('setup')}>Initialize workspace</button></div>
      </div>
    </section>}
    {error && <p role="alert">{error}</p>}
    {job && <JobView key={job.id} jobId={job.id} onUpdate={update}/>}

    <section className="section" aria-labelledby="set-checks">
      <div className="section-header"><h2 id="set-checks">Capability checks</h2><p>Updated by setup and by the worker.</p></div>
      <div className="table-scroll"><table aria-label="Capability checks">
        <thead><tr><th scope="col">Check</th><th scope="col">State</th><th scope="col">Message</th><th scope="col">Checked (UTC)</th></tr></thead>
        <tbody>{status.checks.length ? status.checks.map(check => <tr key={check.name}>
          <th scope="row">{check.name}</th>
          <td><StatusBadge state={check.state === 'ok' ? 'ok' : check.state}>{check.state}</StatusBadge></td>
          <td className="muted">{check.message ?? '—'}</td>
          <td>{check.checked_at ? check.checked_at.slice(0, 16).replace('T', ' ') : 'Not checked'}</td>
        </tr>) : <tr><td colSpan={4} className="muted">No checks have run yet.</td></tr>}</tbody>
      </table></div>
    </section>
  </div>;
}
