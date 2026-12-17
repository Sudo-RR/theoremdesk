// Original, synthetic one-page notes. Frozen split by document, never model-generated gold labels at run time.
// title | exact page | development or held-out question 1 | question 2
const rows = `Oscillator|The ground state of the harmonic oscillator has Gaussian position amplitude.|Which ground state has Gaussian amplitude?|What shape describes the oscillator vacuum?
Hydrogen|Coulomb bound state energies scale with inverse principal quantum number squared.|How do Coulomb energies scale?|Which bound spectrum involves inverse squares?
Quantum tunnelling|The transmission coefficient falls exponentially for a thick rectangular barrier.|What happens to transmission for a thick barrier?|Where does exponential suppression arise?
Angular momentum|Equation (2.7) gives the commutator of two spin components.|Which formula labels the spin commutator?|What does equation (2.7) describe?
Scalar fields|The Klein-Gordon operator acts on a free relativistic scalar field.|Which operator describes a free scalar?|Where is the Klein-Gordon equation used?
Electrodynamics|Gauge invariance constrains the photon self energy via a Ward identity.|What symmetry constrains photon self energy?|Find a Ward identity.
Renormalization|The beta function encodes the scale dependence of a running coupling.|Which function tracks coupling evolution?|What is the beta function used for?
Fermions|The Dirac equation is first order in time for relativistic spinors.|What equation evolves spinors?|Which fermion equation is first order?
Spin chains|Bethe ansatz wavefunctions combine permutations of plane waves.|How are Bethe states constructed?|Where are plane waves permuted?
Spectral curves|The QSC involves analytic continuation across branch cuts in a spectral parameter.|Find the QSC.|What construction continues through cuts?
Solitons|The KdV solitary wave has speed proportional to its amplitude.|How does KdV speed depend on amplitude?|Which solitary wave moves faster as it grows?
Kinks|The sine-Gordon kink interpolates between neighboring vacua.|What connects adjacent vacua?|Find sine-Gordon solutions.
Integral equations|Thermodynamic Bethe ansatz (TBA) describes equilibrium via pseudoenergies.|What does TBA compute?|Which equilibrium method uses pseudoenergies?
Baxter equation|A Baxter relation links a transfer matrix eigenvalue with shifted Q functions.|Which relation shifts Q functions?|How does Baxter use the transfer matrix?
Holography|The AdS/CFT correspondence relates gravitational and conformal descriptions.|Find AdS/CFT.|What duality links gravity and conformal theory?
Lie algebras|The sl(2) algebra has raising and lowering operators and a Cartan generator.|Which algebra has a Cartan generator?|Find sl(2).
Heat flow|Equation (4.3) assumes a positive diffusion coefficient for forward heat evolution.|What sign is assumed in (4.3)?|What condition is imposed on diffusion?
Functional analysis|Uniform boundedness requires a Banach domain in the standard theorem.|What domain assumption ensures uniform boundedness?|Where is completeness of the normed domain needed?
Point set topology|Continuous images of compact spaces remain compact.|Which maps preserve compactness?|What happens to compact images?
Complex analysis|The residue theorem evaluates contour integrals using enclosed poles.|How can enclosed poles determine an integral?|What theorem computes contour integrals?
Groups|Lagrange's theorem says subgroup order divides finite group order.|Which divisibility holds for subgroups?|Where is Lagrange's theorem applied?
Probability|The weak law of large numbers concerns convergence in probability of sample averages.|Which limit applies to sample averages?|How does the weak law express convergence?
Differential geometry|The Levi-Civita connection is torsion free and compatible with the metric.|Which connection preserves the metric?|What are the Levi-Civita assumptions?
Number theory|The Euclidean algorithm computes a greatest common divisor by repeated division.|Which method uses repeated division?|How do we compute the greatest common divisor?
Linear algebra|A real symmetric matrix admits an orthonormal eigenbasis.|What hypothesis gives orthogonal diagonalization?|When does an orthonormal eigenbasis exist?`.split('\n').map(s=>s.split('|'));
const negatives=['Neutrino masses','Dark matter cross section','Planetary orbital period','Protein folding rates','Weather forecast','Black hole merger date','Cosmological constant measurement','Solar wind velocity','Lattice spacing in experiment X','Open ocean temperature'];
module.exports = {
 corpus: rows.map(([title,text])=>[title,text]),
 queries: [...rows.flatMap(([, ,a,b],i)=>[[a,i],[b,i]]), ...negatives.map(q=>[q,null])],
 split: i=> i<30 || (i>=50 && i<55) ? 'dev':'held'
};
