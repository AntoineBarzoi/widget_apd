// === SCRIPT TABLEAU D'ANALYSE DES DÉPENSES ===

// Variables globales
let donneesAnalyse = [];
let gristReady = false;
// Variables pour le tri
let triActuel = { colonne: 'montant2024', ordre: 'desc' };
let donneesAffichees = [];

// === FONCTIONS UTILITAIRES ===

function formaterMontant(montant) {
    if (montant === null || montant === undefined || isNaN(montant)) {
        return '0 €';
    }
    return new Intl.NumberFormat('fr-FR', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 0
    }).format(montant) + ' €';
}

function formaterPourcentage(pourcentage) {
    if (pourcentage === null || pourcentage === undefined || isNaN(pourcentage)) {
        return '0,0%';
    }
    return new Intl.NumberFormat('fr-FR', {
        style: 'percent',
        minimumFractionDigits: 1,
        maximumFractionDigits: 1
    }).format(pourcentage / 100);
}

function getClasseEcart(ecart) {
    if (ecart > 0) return 'ecart-positif';
    if (ecart < 0) return 'ecart-negatif';
    return 'ecart-neutre';
}

// === FONCTION PRINCIPALE DE CHARGEMENT ===

async function chargerDonnees() {
    const loadingDiv = document.getElementById('loading');
    const errorDiv = document.getElementById('error');
    const tableauDiv = document.getElementById('tableau-analyse');
    const statsDiv = document.getElementById('stats');
    
    try {
        // Mise à jour de l'interface
        loadingDiv.style.display = 'block';
        errorDiv.style.display = 'none';
        tableauDiv.style.display = 'none';
        statsDiv.style.display = 'none';
        
        // Vérification de la disponibilité de Grist
        if (typeof grist === 'undefined') {
            throw new Error('L\'API Grist n\'est pas disponible. Veuillez vérifier que ce widget est bien exécuté dans Grist.');
        }
        
        // Récupération des données depuis Grist
        console.log('Récupération des données de la table Operations_visibles...');
        const data = await grist.docApi.fetchTable('Operations_visibles');
        
        if (!data || !data.id || data.id.length === 0) {
            throw new Error('Aucune donnée trouvée dans la table Operations_visibles');
        }
        
        console.log(`${data.id.length} enregistrements récupérés`);
        
        // Conversion en format lignes selon le template Grist
        const rows = [];
        for (let i = 0; i < data.id.length; i++) {
            rows.push({
                id: data.id[i],
                Pays: data.Pays ? data.Pays[i] : 'Non défini',
                Collectivite: data.Collectivite ? data.Collectivite[i] : '',
                Montant_verse: data.Montant_verse ? parseFloat(data.Montant_verse[i]) || 0 : 0,
                Annee: data.Annee_texte_ ? parseInt(data.Annee_texte_[i]) : null
            });
        }
        
        // Filtrage des données valides (années 2023 et 2024)
        const rowsFiltered = rows.filter(row => row.Annee === 2023 || row.Annee === 2024);
        console.log(`${rowsFiltered.length} enregistrements pour 2023-2024`);
        
        if (rowsFiltered.length === 0) {
            throw new Error('Aucune donnée trouvée pour les années 2023 ou 2024');
        }
        
        // Traitement et agrégation des données
        window.donneesRaw = rowsFiltered; // Sauvegarde des données brutes pour le filtrage
        donneesAnalyse = traiterDonnees(rowsFiltered); // Traitement et agrégation des données
        peuplerSelectCollectivitesDepuisRaw(rowsFiltered); // Peuplement du select des collectivités (basé sur les données brutes)
        
        if (donneesAnalyse.length === 0) {
            throw new Error('Aucune donnée agrégée après traitement');
        }
        
        // Affichage des résultats
        afficherTableau(donneesAnalyse);
        afficherStatistiques(donneesAnalyse);
        
        // Mise à jour de l'interface
        loadingDiv.style.display = 'none';
        tableauDiv.style.display = 'table';
        statsDiv.style.display = 'grid';
        
        console.log('Chargement terminé avec succès');
        
    } catch (error) {
        console.error('Erreur lors du chargement:', error);
        
        loadingDiv.style.display = 'none';
        errorDiv.innerHTML = `
            <strong>Erreur de chargement :</strong><br>
            ${error.message}
        `;
        errorDiv.style.display = 'block';
    }
}

// === TRAITEMENT ET AGRÉGATION DES DONNÉES ===

function traiterDonnees(rows) {
    console.log('Début du traitement des données...');
    const agregation = {};
    
    // Agrégation par pays et année
    rows.forEach(row => {
        const pays = row.Pays || 'Non défini';
        const annee = row.Annee;
        const montant = parseFloat(row.Montant_verse) || 0;
        const collectivite = row.Collectivite || '';
        
        // Initialisation de l'objet pays
        if (!agregation[pays]) {
            agregation[pays] = {
                pays: pays,
                montant2023: 0,
                montant2024: 0,
                collectivites2023: new Set(),
                collectivites2024: new Set()
            };
        }
        
        // Agrégation par année
        if (annee === 2023) {
            agregation[pays].montant2023 += montant;
            if (collectivite && collectivite.trim()) {
                agregation[pays].collectivites2023.add(collectivite);
            }
        } else if (annee === 2024) {
            agregation[pays].montant2024 += montant;
            if (collectivite && collectivite.trim()) {
                agregation[pays].collectivites2024.add(collectivite);
            }
        }
    });
    
    // Conversion en tableau avec calculs d'écarts
    const resultat = Object.values(agregation)
        .filter(item => item.montant2023 > 0 || item.montant2024 > 0) // Exclure les pays sans montants
        .map(item => {
            const ecartAbsolu = item.montant2024 - item.montant2023;
            const evolutionPct = item.montant2023 !== 0 
                ? ((item.montant2024 - item.montant2023) / Math.abs(item.montant2023)) * 100 
                : (item.montant2024 !== 0 ? 100 : 0);
            
            return {
                pays: item.pays,
                montant2023: item.montant2023,
                montant2024: item.montant2024,
                ecartAbsolu: ecartAbsolu,
                evolutionPct: evolutionPct,
                nbCollectivites2023: item.collectivites2023.size,
                nbCollectivites2024: item.collectivites2024.size,
                collectivites2023: Array.from(item.collectivites2023).sort().join(', '),
                collectivites2024: Array.from(item.collectivites2024).sort().join(', ')
            };
        });
    
    // Tri par montant 2024 décroissant
    const resultTrie = resultat.sort((a, b) => b.montant2024 - a.montant2024);
    
    console.log(`${resultTrie.length} pays traités après agrégation`);
    return resultTrie;
}

// === AFFICHAGE DU TABLEAU ===

function afficherTableau(donnees) {
  // Sauvegarder les données affichées pour le tri
  donneesAffichees = donnees;
    const tbody = document.getElementById('tableau-body');
    tbody.innerHTML = '';
    
    let total2023 = 0;
    let total2024 = 0;
    
    // Lignes de données
    donnees.forEach((item, index) => {
        total2023 += item.montant2023;
        total2024 += item.montant2024;
        
        const row = document.createElement('tr');
        
        const collectivites2023Info = item.collectivites2023 
            ? `${item.nbCollectivites2023} collectivité(s) : ${item.collectivites2023}`
            : `${item.nbCollectivites2023} collectivité(s)`;
            
        const collectivites2024Info = item.collectivites2024 
            ? `${item.nbCollectivites2024} collectivité(s) : ${item.collectivites2024}`
            : `${item.nbCollectivites2024} collectivité(s)`;
        
        row.innerHTML = `
            <td class="pays-cell">${item.pays}</td>
            <td class="montant">${formaterMontant(item.montant2023)}</td>
            <td class="montant">${formaterMontant(item.montant2024)}</td>
            <td class="montant ${getClasseEcart(item.ecartAbsolu)}">
                ${item.ecartAbsolu >= 0 ? '+' : ''}${formaterMontant(item.ecartAbsolu)}
            </td>
            <td class="montant ${getClasseEcart(item.evolutionPct)}">
                ${item.evolutionPct >= 0 ? '+' : ''}${formaterPourcentage(item.evolutionPct)}
            </td>
            <td style="text-align: center;" title="${collectivites2023Info}">
                <span class="collectivites-info">${item.nbCollectivites2023}</span>
            </td>
            <td style="text-align: center;" title="${collectivites2024Info}">
                <span class="collectivites-info">${item.nbCollectivites2024}</span>
            </td>
        `;
        tbody.appendChild(row);
    });
    
    // Ligne de total
    const totalEcart = total2024 - total2023;
    const totalEvolution = total2023 !== 0 ? ((total2024 - total2023) / Math.abs(total2023)) * 100 : 0;
    
    const totalRow = document.createElement('tr');
    totalRow.className = 'total-row';
    totalRow.innerHTML = `
        <td><strong>TOTAL GÉNÉRAL</strong></td>
        <td class="montant"><strong>${formaterMontant(total2023)}</strong></td>
        <td class="montant"><strong>${formaterMontant(total2024)}</strong></td>
        <td class="montant ${getClasseEcart(totalEcart)}">
            <strong>${totalEcart >= 0 ? '+' : ''}${formaterMontant(totalEcart)}</strong>
        </td>
        <td class="montant ${getClasseEcart(totalEvolution)}">
            <strong>${totalEvolution >= 0 ? '+' : ''}${formaterPourcentage(totalEvolution)}</strong>
        </td>
        <td colspan="2" style="text-align: center;">
            <strong>${donnees.length} pays analysés</strong>
        </td>
    `;
    tbody.appendChild(totalRow);
}

// === AFFICHAGE DES STATISTIQUES ===

function afficherStatistiques(donnees) {
    const total2023 = donnees.reduce((sum, item) => sum + item.montant2023, 0);
    const total2024 = donnees.reduce((sum, item) => sum + item.montant2024, 0);
    const evolutionGlobale = total2023 !== 0 ? ((total2024 - total2023) / Math.abs(total2023)) * 100 : 0;
    
    document.getElementById('totalPays').textContent = donnees.length;
    document.getElementById('total2023').textContent = formaterMontant(total2023);
    document.getElementById('total2024').textContent = formaterMontant(total2024);
    
    const evolutionElement = document.getElementById('evolutionGlobale');
    evolutionElement.textContent = (evolutionGlobale >= 0 ? '+' : '') + formaterPourcentage(evolutionGlobale);
    evolutionElement.className = 'stat-value ' + getClasseEcart(evolutionGlobale);
}

// === FONCTION DE TRI ===

function trierTableau(colonne) {
    // Déterminer l'ordre de tri
    if (triActuel.colonne === colonne) {
        triActuel.ordre = triActuel.ordre === 'asc' ? 'desc' : 'asc';
    } else {
        triActuel.colonne = colonne;
        triActuel.ordre = colonne === 'collectivite' ? 'asc' : 'desc'; // Alphabétique par défaut pour les textes
    }
    
    // Récupérer les données actuellement affichées
    const input = document.getElementById('filtre-collectivite');
    const donneesATrier = input && input.value.trim() ? donneesAffichees : donneesAnalyse;
    
    // Trier les données
    const donneesTriees = [...donneesATrier].sort((a, b) => {
        let valeurA = a[colonne];
        let valeurB = b[colonne];
        
        // Gestion des types de données
        if (typeof valeurA === 'string' && typeof valeurB === 'string') {
            valeurA = valeurA.toLowerCase();
            valeurB = valeurB.toLowerCase();
        }
        
        // Comparaison
        if (valeurA < valeurB) {
            return triActuel.ordre === 'asc' ? -1 : 1;
        }
        if (valeurA > valeurB) {
            return triActuel.ordre === 'asc' ? 1 : -1;
        }
        return 0;
    });
    
    // Mettre à jour les indicateurs visuels
    mettreAJourIndicateursTri();
    
    // Afficher les données triées
    afficherTableau(donneesTriees);
    afficherStatistiques(donneesTriees);
    
    // Sauvegarder les données affichées
    donneesAffichees = donneesTriees;
}

function mettreAJourIndicateursTri() {
    // Supprimer tous les indicateurs existants
    document.querySelectorAll('.sortable').forEach(th => {
        th.classList.remove('sort-asc', 'sort-desc');
    });
    
    // Ajouter l'indicateur sur la colonne active
    const colonneActive = document.querySelector(`th[onclick="trierTableau('${triActuel.colonne}')"]`);
    if (colonneActive) {
        colonneActive.classList.add(triActuel.ordre === 'asc' ? 'sort-asc' : 'sort-desc');
    }
}

// === FONCTIONS DE FILTRAGE ===

// Variables pour le filtrage
let donneesCompletes = [];
let collectivitesUniques = [];

// Fonction pour peupler le datalist des collectivités
function peuplerSelectCollectivitesDepuisRaw(donneesRaw) {
    const datalist = document.getElementById('collectivites-options');
    
    // Récupérer toutes les collectivités uniques depuis les données brutes
    const collectivitesSet = new Set();
    donneesRaw.forEach(row => {
        const collectivite = row.Collectivite;
        if (collectivite && collectivite.trim()) {
            collectivitesSet.add(collectivite.trim());
        }
    });
    
    collectivitesUniques = Array.from(collectivitesSet).sort();
    
    // Vider et repeupler le datalist
    datalist.innerHTML = '';
    collectivitesUniques.forEach(collectivite => {
        const option = document.createElement('option');
        option.value = collectivite;
        datalist.appendChild(option);
    });
}

// Fonction de filtrage avec recherche textuelle
function filtrerParCollectiviteAvecRecherche() {
    const input = document.getElementById('filtre-collectivite');
    const valeur = input.value.trim();
    
    if (!valeur) {
        // Afficher toutes les données si champ vide
        afficherTableau(donneesAnalyse);
        donneesAffichees = donneesAnalyses;
        afficherStatistiques(donneesAnalyse);
        return;
    }
    
    // Chercher une correspondance exacte d'abord
    let collectiviteTrouvee = collectivitesUniques.find(c => c === valeur);
    
    // Si pas de correspondance exacte, chercher la première qui contient le texte
    if (!collectiviteTrouvee) {
        collectiviteTrouvee = collectivitesUniques.find(c => 
            c.toLowerCase().includes(valeur.toLowerCase())
        );
    }
    
    if (collectiviteTrouvee) {
        // Re-traiter les données avec le filtre
        const donneesFiltrees = retraiterDonneesAvecFiltre(collectiviteTrouvee);
        afficherTableau(donneesFiltrees);
        donneesAffichees = donneesFiltrees;
        afficherStatistiques(donneesFiltrees);
    } else {
        // Aucune correspondance trouvée, afficher tableau vide
        afficherTableau([]);
        donneesAffichees = []; 
        afficherStatistiques([]);
    }
}

// Fonction pour réinitialiser le filtre
function resetFiltre() {
    const input = document.getElementById('filtre-collectivite');
    input.value = '';
    afficherTableau(donneesAnalyse);
    donneesAffichees = donneesAnalyse;
    afficherStatistiques(donneesAnalyse);
    input.focus();
}

// Fonction pour retraiter les données avec filtre sur collectivité
function retraiterDonneesAvecFiltre(collectiviteFiltre) {
    // Récupérer les données brutes depuis la variable globale
    if (!window.donneesRaw) {
        console.error('Données brutes non disponibles pour le filtrage');
        return [];
    }
    
    // Filtrer les données brutes par collectivité
    const donneesRawFiltrees = window.donneesRaw.filter(row => {
        const collectivite = row.Collectivite || '';
        return collectivite === collectiviteFiltre;
    });
    
    // Re-appliquer le traitement d'agrégation
    return traiterDonnees(donneesRawFiltrees);
}

// === EXPORT CSV ===

function exporterCSV() {
    if (donneesAnalyse.length === 0) {
        alert('Aucune donnée à exporter. Veuillez d\'abord charger les données.');
        return;
    }
    
    try {
        const headers = [
            'Pays',
            'Montant 2023',
            'Montant 2024',
            'Écart absolu',
            'Évolution %',
            'Collectivités 2023',
            'Collectivités 2024'
        ];
        
        const csvContent = [
            headers.join(';'),
            ...donneesAnalyse.map(item => [
                item.pays,
                Math.round(item.montant2023).toString(),
                Math.round(item.montant2024).toString(),
                Math.round(item.ecartAbsolu).toString(),
                item.evolutionPct.toFixed(2).replace('.', ','),
                item.nbCollectivites2023,
                item.nbCollectivites2024
            ].join(';'))
        ].join('\n');
        
        // Ajout de l'en-tête UTF-8 pour Excel
        const bom = '\uFEFF';
        const blob = new Blob([bom + csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        const url = URL.createObjectURL(blob);
        
        const dateStr = new Date().toISOString().split('T')[0];
        link.href = url;
        link.download = `analyse_depenses_par_pays_${dateStr}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        
        console.log('Export CSV réalisé avec succès');
    } catch (error) {
        console.error('Erreur lors de l\'export CSV:', error);
        alert('Erreur lors de l\'export CSV. Veuillez réessayer.');
    }
}

// === INITIALISATION ET GESTION DES ÉVÉNEMENTS ===

function initialiserWidget() {
    console.log('Initialisation du widget...');
    
    // Vérification périodique de la disponibilité de Grist
    function verifierGrist() {
        if (typeof grist !== 'undefined' && !gristReady) {
            console.log('API Grist détectée, chargement des données...');
            gristReady = true;
            
            // Attendre que Grist soit complètement prêt
            if (typeof grist.ready === 'function') {
                try {
                    const readyPromise = grist.ready();
                    if (readyPromise && typeof readyPromise.then === 'function') {
                        readyPromise.then(() => {
                            console.log('Grist est prêt, chargement automatique des données');
                            chargerDonnees();
                        }).catch(error => {
                            console.error('Erreur lors de l\'initialisation Grist:', error);
                            setTimeout(chargerDonnees, 1000); // Fallback
                        });
                    } else {
                        // grist.ready() n'a pas retourné une promesse
                        setTimeout(chargerDonnees, 500);
                    }
                } catch (error) {
                    console.error('Erreur lors de l\'appel à grist.ready():', error);
                    setTimeout(chargerDonnees, 500);
                }
            } else {
                // Fallback si grist.ready n'existe pas ou n'est pas une fonction
                console.log('grist.ready() non disponible, chargement direct');
                setTimeout(chargerDonnees, 500);
            }
        } else if (typeof grist === 'undefined') {
            // Continuer à vérifier toutes les 500ms
            setTimeout(verifierGrist, 500);
        }
    }
    
    // Démarrer la vérification
    verifierGrist();
}

// === GESTION DES ÉVÉNEMENTS GRIST ===

// Écouter les changements dans Grist pour actualisation automatique
function configurerEcouteursGrist() {
    if (typeof grist !== 'undefined' && grist.on) {
        // Écouter les changements de données
        grist.on('message', (msg) => {
            if (msg.tableId === 'Operations_visibles' && msg.type === 'tableData') {
                console.log('Changement détecté dans la table, rechargement automatique...');
                setTimeout(chargerDonnees, 1000);
            }
        });
    }
}

// === GESTION DU REDIMENSIONNEMENT ===

function ajusterTailleWidget() {
    if (typeof grist !== 'undefined' && grist.setOption) {
        // Calculer la hauteur nécessaire
        const container = document.querySelector('.container');
        if (container) {
            const hauteur = container.offsetHeight + 40; // Marge
            grist.setOption('height', Math.min(hauteur, 800)); // Maximum 800px
        }
    }
}

// === GESTIONNAIRE D'ERREURS GLOBAL ===

window.addEventListener('error', function(event) {
    console.error('Erreur JavaScript:', event.error);
    const errorDiv = document.getElementById('error');
    if (errorDiv) {
        errorDiv.innerHTML = `
            <strong>Erreur technique :</strong><br>
            ${event.error?.message || 'Une erreur inattendue s\'est produite'}
        `;
        errorDiv.style.display = 'block';
        document.getElementById('loading').style.display = 'none';
    }
});

// === POINTS D'ENTRÉE ===

// Initialisation au chargement du DOM
document.addEventListener('DOMContentLoaded', function() {
    console.log('DOM chargé, initialisation du widget...');
    initialiserWidget();
});

// Initialisation alternative si le DOM est déjà chargé
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initialiserWidget);
} else {
    // DOM déjà chargé
    initialiserWidget();
}

// === FONCTIONS UTILITAIRES SUPPLÉMENTAIRES ===

// Débounce pour éviter les appels multiples
function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

// Version debouncée du chargement des données
const chargerDonneesDebounced = debounce(chargerDonnees, 300);

// === GESTION DE LA PERFORMANCE ===

// Optimisation du rendu pour de gros volumes de données
function afficherTableauOptimise(donnees) {
    if (donnees.length > 1000) {
        // Pour de gros volumes, utiliser DocumentFragment
        const tbody = document.getElementById('tableau-body');
        const fragment = document.createDocumentFragment();
        
        donnees.forEach(item => {
            const row = document.createElement('tr');
            // ... construction de la ligne
            fragment.appendChild(row);
        });
        
        tbody.innerHTML = '';
        tbody.appendChild(fragment);
    } else {
        // Pour les petits volumes, utiliser la méthode standard
        afficherTableau(donnees);
    }
}

// === ACCESSIBILITÉ ===

// Gestion des raccourcis clavier
document.addEventListener('keydown', function(event) {
    // Ctrl+R ou F5 : Actualiser
    if ((event.ctrlKey && event.key === 'r') || event.key === 'F5') {
        event.preventDefault();
        chargerDonnees();
    }
    
    // Ctrl+E : Exporter
    if (event.ctrlKey && event.key === 'e') {
        event.preventDefault();
        exporterCSV();
    }
});

// === FONCTIONS DE DIAGNOSTIC ===

function diagnostiquerEnvironnement() {
    console.log('=== DIAGNOSTIC ENVIRONNEMENT ===');
    console.log('- Grist disponible:', typeof grist !== 'undefined');
    console.log('- Document ready state:', document.readyState);
    console.log('- User agent:', navigator.userAgent);
    console.log('- Taille viewport:', window.innerWidth + 'x' + window.innerHeight);
    
    if (typeof grist !== 'undefined') {
        console.log('- Grist ready function:', typeof grist.ready === 'function');
        console.log('- Grist docApi:', typeof grist.docApi === 'object');
    }
}

// Lancer le diagnostic en cas de problème
window.diagnostiquer = diagnostiquerEnvironnement;

// === COMPATIBILITÉ ET FALLBACKS ===

// Polyfill pour les navigateurs anciens
if (!Array.prototype.includes) {
    Array.prototype.includes = function(searchElement) {
        return this.indexOf(searchElement) !== -1;
    };
}

// Fallback pour Intl si non disponible
if (typeof Intl === 'undefined' || !Intl.NumberFormat) {
    window.formaterMontant = function(montant) {
        if (isNaN(montant)) return '0 €';
        return Math.round(montant).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    };
    
    window.formaterPourcentage = function(pourcentage) {
        if (isNaN(pourcentage)) return '0,0%';
        return (pourcentage).toFixed(1).replace('.', ',') + '%';
    };
}
