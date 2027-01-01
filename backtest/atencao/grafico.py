from relatorio import *
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
i0 = pd.Timestamp('2024-10-30'); ix = pd.date_range(i0, FIM); ok = [d for d in ix if d in blo.dropna().index]; e = pd.Series({d: estado(d) for d in ok})
f, ax = plt.subplots(3, 1, figsize=(11, 7.6), sharex=True, gridspec_kw={'height_ratios': [2, 2, 2]})
ax[0].plot(btc[ix] / 1000, color='#2a4d7c', lw=1.5); ax[0].set_title('Preço do Bitcoin (milhares USD)', loc='left', fontsize=10.5)
g = ganho.sum(axis=1, min_count=6)[ix] / 1000
ax[1].fill_between(ix, g.where(g >= 0), color='#1b7f4b', alpha=.55, lw=0); ax[1].fill_between(ix, g.where(g < 0), color='#b3261e', alpha=.65, lw=0); ax[1].axhline(0, color='#555', lw=.7); ax[1].set_title('Novos seguidores por dia em 6 contas do setor no X (milhares)', loc='left', fontsize=10.5)
w = R['wb'][2][ix] / 1000; ax[2].plot(w, color='#7a5195', lw=1.5); ax[2].set_ylim(0); ax[2].set_title('Leituras diárias de "Bitcoin" na Wikipedia, 9 línguas (milhares)', loc='left', fontsize=10.5)
for a in ax:
    a.spines[['top', 'right']].set_visible(False); a.grid(axis='y', alpha=.25)
    for st, c in (('ADOÇÃO', '#1b7f4b'), ('BARULHO SEM ADOÇÃO', '#c77700')):
        for d in e.index[e == st]: a.axvspan(d, d + pd.Timedelta(days=1), color=c, alpha=.16, lw=0)
h = [plt.Rectangle((0, 0), 1, 1, color=c, alpha=.3) for c in ('#1b7f4b', '#c77700')]; f.legend(h, ['Adoção: pesquisa e seguidores em alta', 'Barulho sem adoção: muita conversa, seguidores a estagnar'], loc='upper right', ncol=2, frameon=False, fontsize=9.5)
f.suptitle('Interesse por cripto', x=.01, ha='left', weight='bold', fontsize=13); f.tight_layout(rect=(0, 0, 1, .97)); f.savefig('docs/relatorio-interesse.png', dpi=150)
