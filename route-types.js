// ---------------------------------------------------------------
// CendurOFF – kdo smí jaký typ trasy (v5.304)
// Transportní trasy tvoří číslovanou síť CendurOFF: přidat je (nebo na ně přepnout jinou trasu) smí jen moderátor a admin.
// Cenduro a Offroad je komunitní obsah, ty přidává kdokoli přihlášený.
// ---------------------------------------------------------------
const ROUTE_TYPES = ['transport', 'cenduro', 'offroad'];
const NETWORK_MSG = 'Transportní trasy tvoří síť CendurOFF a přidávají je jen moderátoři a admin. Vyber Cenduro nebo Offroad.';

const mayNetwork = user => !!user && (user.role === 'admin' || user.role === 'moderator');

// '' = v pořádku, jinak text chyby. before = dosavadní typ trasy (kdo transportní trasu už má, může ji dál upravovat)
function typeError(user, type, before) {
  return type === 'transport' && before !== 'transport' && !mayNetwork(user) ? NETWORK_MSG : '';
}
module.exports = { ROUTE_TYPES, NETWORK_MSG, mayNetwork, typeError };
