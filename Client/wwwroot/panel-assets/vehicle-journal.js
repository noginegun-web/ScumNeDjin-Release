/* Vehicle journal: paged shared server snapshot, no game commands or per-row requests. */
(() => {
  'use strict';
  if(window.ScumVehicleJournal || typeof setAuditTab!=='function')return;
  const locales=['ru','en','pt-BR','de','fr','es'];
  const words={
    title:['Транспорт','Vehicles','Veículos','Fahrzeuge','Véhicules','Vehículos'],
    all:['Все','All','Todos','Alle','Tous','Todos'],
    deleted:['Удалён','Deleted','Removido','Entfernt','Supprimé','Eliminado'],
    stolen:['Украден','Stolen','Roubado','Gestohlen','Volé','Robado'],
    destroyed:['Уничтожен','Destroyed','Destruído','Zerstört','Détruit','Destruido'],
    sold:['Продан','Sold','Vendido','Verkauft','Vendu','Vendido'],
    disappeared:['Исчезновение по логу SCUM','SCUM disappearance log','Desaparecimento no log SCUM','SCUM-Verschwinden','Disparition dans SCUM','Desaparición en SCUM'],
    missing:['Нет в сохранении','Absent from save','Ausente do salvamento','Nicht im Spielstand','Absent de la sauvegarde','Ausente del guardado'],
    reappeared:['Снова в сохранении','Present again','Presente novamente','Wieder vorhanden','Présent à nouveau','Presente de nuevo'],
    recovered:['Повторная загрузка подтверждена','Reload confirmed','Recarga confirmada','Erneutes Laden bestätigt','Rechargement confirmé','Recarga confirmada'],
    'same-entity-loaded':['Восстановлен защитой','Recovered by protection','Recuperado pela proteção','Durch Schutz wiederhergestellt','Restauré par la protection','Restaurado por la protección'],
    'same-entity-observed':['Штатная загрузка завершилась','Native loading completed','Carregamento do jogo concluído','Ladevorgang des Spiels abgeschlossen','Chargement du jeu terminé','Carga del juego completada'],
    recovery:['Восстановление','Recovery','Recuperação','Wiederherstellung','Restauration','Restauración'],
    'inactive-timer':['Удалён за неактивность','Removed for inactivity','Removido por inatividade','Wegen Inaktivität entfernt','Supprimé pour inactivité','Eliminado por inactividad'],
    'delete-command-correlated':['Исчез после команды удаления','Disappeared after a delete command','Desapareceu após comando de remoção','Nach Löschbefehl verschwunden','Disparu après une commande de suppression','Desapareció tras una orden de eliminación'],
    delayedNote:['В журнале есть команда с этим ID. Отдельное подтверждение её успешного выполнения отсутствует.','A command with this ID is logged. Its successful completion is not independently confirmed.','Há um comando com este ID, sem confirmação independente de conclusão.','Ein Befehl mit dieser ID ist protokolliert; der Erfolg ist nicht unabhängig bestätigt.','Une commande avec cet ID est enregistrée, sans confirmation indépendante de réussite.','Hay una orden con este ID, sin confirmación independiente de éxito.'],
    'recovery-pending':['Ожидает повторной загрузки','Waiting for retry','Aguardando nova tentativa','Wartet auf neuen Ladeversuch','En attente d’une nouvelle tentative','Esperando nuevo intento'],
    'recovery-retrying':['Повторные ошибки загрузки','Repeated load failures','Falhas repetidas ao carregar','Wiederholte Ladefehler','Échecs répétés du chargement','Fallos repetidos de carga'],
    retryNote:['Игра не смогла создать транспорт. Защита сохранила запись и повторяет попытки. Успешная загрузка пока не подтверждена.','The game could not create the vehicle. Protection retained its record and retries. A successful load is still unconfirmed.','O jogo não conseguiu criar o veículo. A proteção preservou o registro e tenta novamente. A carga ainda não foi confirmada.','Das Spiel konnte das Fahrzeug nicht erstellen. Der Schutz bewahrt den Eintrag und versucht es erneut. Erfolgreiches Laden ist noch unbestätigt.','Le jeu n’a pas pu créer le véhicule. La protection conserve l’enregistrement et réessaie. Le chargement reste non confirmé.','El juego no pudo crear el vehículo. La protección conservó el registro y vuelve a intentarlo. La carga sigue sin confirmar.'],
    retryCount:['Неудачных попыток','Failed attempts','Tentativas com falha','Fehlversuche','Tentatives échouées','Intentos fallidos'],
    retryLast:['Последняя ошибка','Last failure','Última falha','Letzter Fehler','Dernier échec','Último fallo'],
    retryNext:['Повтор возможен после','Retry eligible after','Nova tentativa possível após','Erneuter Versuch möglich ab','Nouvelle tentative possible après','Nuevo intento posible después de'],
    'recovery-interrupted':['Результат до перезапуска не подтверждён','Result before restart unconfirmed','Resultado antes do reinício não confirmado','Ergebnis vor Neustart unbestätigt','Résultat avant redémarrage non confirmé','Resultado anterior al reinicio sin confirmar'],
    'recovery-unconfirmed':['Загрузка прежнего ID не подтверждена','Original ID load unconfirmed','Carga do ID original não confirmada','Laden der ursprünglichen ID unbestätigt','Chargement de l’ID initial non confirmé','Carga del ID original sin confirmar'],
    'recovery-cancelled':['Повтор отменён явным удалением','Retry cancelled by explicit removal','Nova tentativa cancelada por remoção explícita','Wiederholung durch explizites Entfernen beendet','Nouvelle tentative annulée par suppression explicite','Reintento cancelado por eliminación explícita'],
    recoveredNote:['Загружен транспорт с прежним ID. Содержимое багажа этим событием не проверяется.','The original vehicle ID was loaded. This event does not verify cargo contents.','O ID original foi carregado. O conteúdo da carga não é verificado por este evento.','Die ursprüngliche Fahrzeug-ID wurde geladen. Der Gepäckinhalt wird dadurch nicht geprüft.','L’ID initial a été chargé. Cet événement ne vérifie pas le contenu du coffre.','Se cargó el ID original. Este evento no verifica el contenido del equipaje.'],
    recoveryTime:['Длительность, с','Duration, s','Duração, s','Dauer, s','Durée, s','Duración, s'],
    recoveryClock:['Время события рассчитано по монотонным часам сервера.','Event time is derived from the server monotonic clock.','Horário calculado pelo relógio monotônico do servidor.','Ereigniszeit aus der monotonen Serveruhr berechnet.','Heure calculée avec l’horloge monotone du serveur.','Hora calculada con el reloj monotónico del servidor.'],
    snapshotOwner:['Владелец по последнему снимку','Owner in latest snapshot','Proprietário no último registro','Besitzer im letzten Stand','Propriétaire du dernier relevé','Propietario en la última lectura'],
    recoveryUnavailable:['Журнал защиты транспорта сейчас недоступен.','Vehicle recovery journal is currently unavailable.','Histórico de recuperação indisponível.','Wiederherstellungsprotokoll derzeit nicht verfügbar.','Journal de restauration indisponible.','Registro de recuperación no disponible.'],
    missingNote:['Нет в двух успешных снимках с интервалом не менее минуты. Причина удаления не установлена.','Absent in two successful snapshots at least a minute apart. Removal cause is unknown.','Ausente em dois registros com intervalo de um minuto. Causa desconhecida.','Fehlt in zwei erfolgreichen Abfragen im Abstand von einer Minute. Ursache unbekannt.','Absent de deux relevés espacés d’une minute. Cause inconnue.','Ausente en dos lecturas separadas por un minuto. Causa desconocida.'],
    returnedNote:['Этот ID снова обнаружен в сохранении.','This ID was found in the save again.','Este ID foi encontrado novamente.','Diese ID ist wieder im Spielstand.','Cet ID est de nouveau présent.','Este ID volvió a aparecer.'],
    spawnReason:['Ошибка восстановления SCUM — совпадение по времени, модели и месту','SCUM spawn failure — time, model and position match','Falha do SCUM — horário, modelo e posição coincidem','SCUM-Spawnfehler — Zeit, Modell und Ort stimmen überein','Échec SCUM — heure, modèle et lieu concordent','Fallo de SCUM — coinciden hora, modelo y posición'],
    spawnNote:['SCUM сообщил «Failed to spawn… Removing spawner». В этой строке нет ID машины: связь установлена по однозначному совпадению, первопричина сбоя не установлена.','SCUM reported “Failed to spawn… Removing spawner”. That line has no vehicle ID: this is a unique correlation, not proof of the underlying cause.','SCUM informou falha ao criar o veículo. Sem ID na linha: correlação única, causa original desconhecida.','SCUM meldete einen Spawnfehler ohne Fahrzeug-ID: eindeutige Korrelation, Grundursache unbekannt.','SCUM signale un échec sans ID du véhicule : corrélation unique, cause initiale inconnue.','SCUM informó un fallo sin ID del vehículo: correlación única, causa inicial desconocida.'],
    source:['Источник','Source','Origem','Quelle','Source','Fuente'],
    renter:['Получатель аренды','Rental recipient','Locatário','Mieter','Locataire','Arrendatario'],
    commandActor:['Учётная запись команды в SCUM','Command account in SCUM','Conta do comando no SCUM','Befehlskonto in SCUM','Compte de la commande SCUM','Cuenta del comando en SCUM'],
    'delete-command':['Удалён командой DestroyVehicle','Deleted by DestroyVehicle command','Removido por DestroyVehicle','Durch DestroyVehicle entfernt','Supprimé par DestroyVehicle','Eliminado por DestroyVehicle'],
    commandNote:['ID и время совпали с командой в admin-логе и исчезновением. Учётная запись может быть служебным контекстом проекта; это не доказывает ручное действие игрока.','Exact ID/time match between admin command and removal. The account may be a project execution context, not a manual player action.','ID e horário coincidem. A conta pode ser contexto automático, não ação manual.','ID und Zeit stimmen überein. Konto kann automatischer Ausführungskontext sein.','ID et heure concordent. Le compte peut être un contexte automatique.','ID y hora coinciden. La cuenta puede ser un contexto automático.'],
    'rental-expired':['Удалён проектом: истёк срок аренды','Project deletion: rental expired','Removido: aluguel expirado','Entfernt: Mietzeit abgelaufen','Supprimé : location expirée','Eliminado: alquiler vencido'],
    'welcome-expired':['Удалён проектом: истёк срок стартовой аренды','Project deletion: starter rental expired','Removido: aluguel inicial expirado','Entfernt: Startermiete abgelaufen','Supprimé : location initiale expirée','Eliminado: alquiler inicial vencido'],
    'rental-return':['Удалён проектом: возврат аренды','Project deletion: rental returned','Removido: aluguel devolvido','Entfernt: Miete zurückgegeben','Supprimé : location rendue','Eliminado: alquiler devuelto'],
    'welcome-return':['Удалён проектом: возврат стартового транспорта','Project deletion: starter vehicle returned','Removido: veículo inicial devolvido','Entfernt: Starterfahrzeug zurückgegeben','Supprimé : véhicule initial rendu','Eliminado: vehículo inicial devuelto'],
    lastSeen:['Последний раз в сохранении','Last seen in save','Último registro','Zuletzt gespeichert','Dernière présence','Último registro'],
    recoveryStart:['Начало восстановления','Recovery started','Início da recuperação','Wiederherstellung begonnen','Début de restauration','Inicio de recuperación'],
    missingSince:['Отсутствие замечено','Absence first observed','Ausência observada','Fehlen bemerkt','Absence constatée','Ausencia detectada'],
    returnedAt:['Снова обнаружен','Seen again','Encontrado novamente','Wieder gefunden','Retrouvé','Encontrado de nuevo'],
    dbUnavailable:['Снимок транспорта недоступен; новые пропажи не определяются.','Vehicle snapshot unavailable; new absences are not inferred.','Registro indisponível; ausências não são inferidas.','Fahrzeugabfrage nicht verfügbar; keine neuen Fehlmeldungen.','Relevé indisponible ; nouvelles absences non déduites.','Lectura no disponible; no se infieren nuevas ausencias.'],
    mainUnavailable:['Основной лог SCUM недоступен: часть причин может отсутствовать.','SCUM main log unavailable: some causes may be missing.','Log principal indisponível: causas podem faltar.','SCUM-Hauptlog nicht verfügbar: Ursachen können fehlen.','Journal principal indisponible : causes potentiellement manquantes.','Registro principal no disponible: pueden faltar causas.'],
    mainLoading:['Причины из основного лога ещё загружаются.','Main-log evidence is still loading.','Carregando evidências do log principal.','Belege aus dem Hauptlog werden geladen.','Chargement du journal principal en cours.','Cargando pruebas del registro principal.'],
    disappearanceNote:['SCUM записал исчезновение. Продажа, удаление или угон не подтверждены.','SCUM recorded a disappearance. Sale, deletion or theft is not confirmed.','SCUM registrou o desaparecimento. Venda, remoção ou roubo não confirmados.','SCUM meldete das Verschwinden. Verkauf, Löschung oder Diebstahl nicht bestätigt.','SCUM a enregistré une disparition. Vente, suppression ou vol non confirmés.','SCUM registró la desaparición. Venta, eliminación o robo no confirmados.'],
    search:['Модель или ID транспорта','Model or vehicle ID','Modelo ou ID do veículo','Modell oder Fahrzeug-ID','Modèle ou ID du véhicule','Modelo o ID del vehículo'],
    sector:['Квадрат','Sector','Setor','Sektor','Secteur','Sector'],
    owner:['Владелец на момент события','Owner at event time','Proprietário no momento','Besitzer zum Ereigniszeitpunkt','Propriétaire lors de l’événement','Propietario en ese momento'],
    unowned:['Без владельца','No owner','Sem proprietário','Ohne Besitzer','Sans propriétaire','Sin propietario'],
    notRecorded:['Не записано источником','Not recorded by source','Não registrado na origem','Nicht in der Quelle erfasst','Non enregistré dans la source','No registrado en la fuente'],
    coords:['Последние координаты','Last coordinates','Últimas coordenadas','Letzte Koordinaten','Dernières coordonnées','Últimas coordenadas'],
    refresh:['Обновить','Refresh','Atualizar','Aktualisieren','Actualiser','Actualizar'],
    prev:['Назад','Previous','Anterior','Zurück','Précédent','Anterior'],
    next:['Далее','Next','Próximo','Weiter','Suivant','Siguiente'],
    empty:['По выбранным фильтрам событий нет.','No matching events.','Nenhum evento encontrado.','Keine passenden Ereignisse.','Aucun événement correspondant.','No hay eventos coincidentes.'],
    loading:['Чтение журнала…','Reading journal…','Lendo histórico…','Protokoll wird geladen…','Chargement du journal…','Cargando historial…'],
    indexing:['Загружается история; новые записи появятся автоматически.','History is loading; events will appear automatically.','Carregando histórico; eventos aparecerão automaticamente.','Verlauf wird geladen; Ereignisse erscheinen automatisch.','Historique en cours; les événements apparaîtront automatiquement.','Cargando historial; los eventos aparecerán automáticamente.'],
    pending:['Серверная часть журнала ещё не активирована. Она станет доступна после установки обновления при плановом рестарте.','The journal backend is not active yet. It requires the update at a scheduled restart.','O histórico requer a atualização do servidor no próximo reinício programado.','Das Journal benötigt das Serverupdate beim geplanten Neustart.','Le journal nécessite la mise à jour lors du redémarrage planifié.','El historial requiere la actualización en el reinicio programado.'],
    error:['Не удалось обновить журнал. Повторите запрос.','Could not refresh the journal. Retry the request.','Não foi possível atualizar. Tente novamente.','Aktualisierung fehlgeschlagen. Erneut versuchen.','Actualisation impossible. Réessayez.','No se pudo actualizar. Inténtelo de nuevo.'],
    limited:['Источник сообщает о пробеле в истории.','The source reports a history gap.','A fonte indica uma lacuna no histórico.','Die Quelle meldet eine Lücke im Verlauf.','La source signale une lacune dans l’historique.','La fuente indica un vacío en el historial.'],
    legacyGap:['В журнале осталась отметка о старом пробеле. Причина неизвестна.','The journal still flags an earlier gap. Its cause is unknown.','O histórico ainda indica uma lacuna antiga de causa desconhecida.','Eine frühere Lücke ist noch vermerkt. Die Ursache ist unbekannt.','Une ancienne lacune reste signalée. Sa cause est inconnue.','Sigue marcada una laguna anterior. Se desconoce la causa.'],
    flagged:['Отметка от','Flag recorded on','Registrada em','Vermerkt am','Signalée le','Marcada el'],
    storage:['Источник или сохранение журнала недоступны. Показана последняя успешная выборка.','Source or storage unavailable. Showing the last successful snapshot.','Origem ou armazenamento indisponível. Exibindo último registro válido.','Quelle oder Speicher nicht verfügbar. Letzter erfolgreicher Stand.','Source ou stockage indisponible. Dernier relevé valide affiché.','Origen o almacenamiento no disponible. Últimos datos válidos.'],
    note:['Доступные записи SCUM за 15 дней. По ним нельзя подтвердить владельца или угон.','Available SCUM records for the last 15 days. Ownership and theft cannot be verified.','Registros disponíveis dos últimos 15 dias. Não é possível confirmar o dono ou roubo.','Verfügbare Einträge der letzten 15 Tage. Besitzer und Diebstahl sind nicht nachweisbar.','Données disponibles des 15 derniers jours. Impossible de confirmer le propriétaire ou le vol.','Registros disponibles de los últimos 15 días. No se puede confirmar el propietario ni el robo.'],
    actor:['Участник','Actor','Participante','Beteiligter','Participant','Participante'],
    exploded:['Взорвался','Exploded','Explodiu','Explodiert','A explosé','Explotó'],
    confirmed:['Подтверждено','Confirmed','Confirmado','Bestätigt','Confirmé','Confirmado'],
    probable:['Вероятная причина','Likely cause','Causa provável','Wahrscheinliche Ursache','Cause probable','Causa probable'],
    unknownCause:['Причина не установлена','Cause unknown','Causa desconhecida','Ursache unbekannt','Cause inconnue','Causa desconocida'],
    partialEvidence:['Данные неполные','Incomplete data','Dados incompletos','Unvollständige Daten','Données incomplètes','Datos incompletos'],
    evidence:['Детали события','Event details','Detalhes do evento','Ereignisdetails','Détails de l’événement','Detalles del evento'],
    reference:['Время и расстояние относительно события','Time and distance from this event','Tempo e distância em relação ao evento','Zeit und Entfernung zum Ereignis','Temps et distance par rapport à l’événement','Tiempo y distancia respecto al evento'],
    nearbyNote:['Близость к машине не доказывает причастность.','Proximity to the vehicle does not establish involvement.','A proximidade do veículo não comprova envolvimento.','Nähe zum Fahrzeug belegt keine Beteiligung.','La proximité du véhicule ne prouve aucune implication.','La cercanía al vehículo no demuestra participación.'],
    lastPosition:['Последняя отметка машины','Last vehicle position','Última posição do veículo','Letzte Fahrzeugposition','Dernière position du véhicule','Última posición del vehículo'],
    nearestPlayer:['Ближайший игрок по снимку','Nearest player in snapshot','Jogador mais próximo no registro','Nächster Spieler in der Aufnahme','Joueur le plus proche au relevé','Jugador más cercano en la captura'],
    inactive:['Неактивность','Inactivity','Inatividade','Inaktivität','Inactivité','Inactividad'],
    forbidden:['Истекло время в запретной зоне','Time limit in restricted zone reached','Tempo esgotado na zona restrita','Zeitlimit in Sperrzone erreicht','Délai en zone interdite écoulé','Tiempo agotado en zona restringida'],
    rental:['Завершение аренды','End of rental','Fim do aluguel','Mietende','Fin de location','Fin del alquiler'],
    garage:['Отправка в гараж','Stored in garage','Guardado na garagem','In Garage eingelagert','Rangement au garage','Guardado en garaje'],
    'spawn-failed':['Ошибка загрузки машины','Vehicle spawn failed','Falha ao criar o veículo','Fahrzeug konnte nicht geladen werden','Échec du chargement du véhicule','Error al cargar el vehículo'],
    commandLogged:['Команда DestroyVehicle','DestroyVehicle command','Comando DestroyVehicle','Befehl DestroyVehicle','Commande DestroyVehicle','Comando DestroyVehicle'],
    detonated:['Детонация взрывчатки','Explosive detonated','Detonação de explosivo','Sprengsatz detoniert','Détonation d’un explosif','Detonación de explosivo'],
    ignited:['Поджог взрывчатки','Explosive ignited','Explosivo aceso','Sprengsatz gezündet','Explosif allumé','Explosivo encendido'],
    'pin-pulled':['Выдернута чека','Pin pulled','Pino removido','Stift gezogen','Goupille retirée','Pasador retirado'],
    'trap-triggered':['Сработала ловушка','Trap triggered','Armadilha acionada','Falle ausgelöst','Piège déclenché','Trampa activada'],
    'trap-armed':['Ловушка взведена','Trap armed','Armadilha armada','Falle scharfgestellt','Piège armé','Trampa armada'],
    'trap-disarmed':['Ловушка обезврежена','Trap disarmed','Armadilha desarmada','Falle entschärft','Piège désarmé','Trampa desarmada'],
    'trap-crafted':['Ловушка изготовлена','Trap crafted','Armadilha criada','Falle hergestellt','Piège fabriqué','Trampa fabricada'],
    death:['Гибель игрока','Player death','Morte de jogador','Tod eines Spielers','Mort d’un joueur','Muerte de un jugador'],
    mounted:['Посадка в транспорт','Entered vehicle','Entrada no veículo','Eingestiegen','Montée à bord','Entrada al vehículo'],
    unmounted:['Выход из транспорта','Exited vehicle','Saída do veículo','Ausgestiegen','Sortie du véhicule','Salida del vehículo']
  };
  const lang=()=>locales.includes(document.documentElement.lang)?document.documentElement.lang:'en';
  const clocks=new Map();
  function journalTime(seconds){
    if(!Number.isFinite(seconds)||!Number.isFinite(new Date(seconds*1000).getTime()))return '—';
    const language=lang();
    if(!clocks.has(language))clocks.set(language,new Intl.DateTimeFormat(language,{
      timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
    }));
    return clocks.get(language).format(seconds*1000)+(language==='ru'?' МСК':' MSK');
  }
  const t=k=>words[k]?.[locales.indexOf(lang())]||k;
  const el=(tag,value='',cls='')=>{const n=document.createElement(tag);n.textContent=value;n.className=cls;return n;};
  const page=document.getElementById('page-audit'),tabs=page?.querySelector('.audit-tabs');if(!page||!tabs)return;
  const oldChildren=[...page.children].filter(n=>!n.classList.contains('page-head')&&n!==tabs);
  const root=el('section','','panel');root.id='vehicleJournal';root.hidden=true;page.append(root);
  const tab=el('button',t('title'),'tab');tab.type='button';tab.setAttribute('role','tab');tab.dataset.auditTab='vehicles';tabs.append(tab);
  let selected=false,category='all',offset=0,pending=null,sequence=0,result=null,scope='',timer=null;
  const context=()=>JSON.stringify([state.apiBase,state.apiConnectionGeneration,state.apiKey]);
  const visible=()=>selected&&state.page==='audit'&&!document.hidden&&!!state.apiKey;
  function journalStatus(data){
    const gap=data.gapMask===1&&data.coverageVersion===1?t('legacyGap'):t('limited');
    const flagged=data.partial||data.gapMask||data.incomplete;
    return [data.loading?t('indexing'):'',flagged?gap:'',
      flagged&&Number.isSafeInteger(data.lastGapUtc)&&data.lastGapUtc>0?t('flagged')+' '+journalTime(data.lastGapUtc):'',
      data.storageError?t('storage'):'',data.checkedAt?journalTime(data.checkedAt):''].filter(Boolean).join(' · ');
  }
  const filters=el('div','','vj-filters'),searchLabel=el('label'),sectorLabel=el('label'),search=el('input'),sectors=el('select');
  search.maxLength=100;search.type='search';searchLabel.append(el('span',t('search')),search);sectorLabel.append(el('span',t('sector')),sectors);
  const stock=[...'DCBAZ'].flatMap(row=>[...'43210'].map(col=>row+col));
  let grid='';
  function sectorOptions(labels=stock){
    const key=labels.join(' ');
    if(grid===key)return;
    const selected=sectors.value;
    sectors.replaceChildren(new Option(t('all'),''),...labels.map(label=>new Option(label,label)));
    if(labels.includes(selected))sectors.value=selected;
    grid=key;
  }
  sectorOptions();
  filters.append(searchLabel,sectorLabel);
  const categories=el('div','','vj-categories'),buttons=new Map();
  for(const k of ['all','deleted','destroyed','sold','disappeared']){const b=el('button',t(k),'tab');b.type='button';b.onclick=()=>{category=k;offset=0;changed();};buttons.set(k,b);categories.append(b);}
  const status=el('div','','vj-status');status.setAttribute('role','status');
  const rows=el('div'),pages=el('div','','vj-pages'),prev=el('button',t('prev'),'btn'),next=el('button',t('next'),'btn'),count=el('span');prev.type=next.type='button';
  prev.onclick=()=>{offset=Math.max(0,offset-100);changed();};next.onclick=()=>{offset+=100;changed();};pages.append(prev,count,next);
  const note=el('p',t('note'),'vj-note hint');root.append(filters,categories,status,rows,pages,note);
  function copy(value){const b=el('button',String(value),'vj-copy');b.type='button';b.title='⧉';b.onclick=()=>window.ScumNedUI.copy(String(value)).then(()=>toast(window.ScumNedUI.text('copied'))).catch(()=>toast(window.ScumNedUI.text('copyFailed')));return b;}
  const causes=new Map(['inactive','forbidden','sold','rental','garage','spawn-failed','delete-command']
    .map(key=>[key,key]).concat([['explosive','detonated'],['trap','trap-triggered']]));
  const eventKeys=new Set(['exploded','destroyed','disappeared','inactive','forbidden','sold','spawn-failed',
    'delete-command','detonated','ignited','pin-pulled','trap-triggered','trap-armed','trap-disarmed',
    'trap-crafted','death','mounted','unmounted','garage','rental']);
  function analysisBlock(r,opened,distanceFormat){
    const a=r.analysis,block=el('div','','vj-analysis'),cause=causes.get(a.cause);
    const level=cause&&['confirmed','probable'].includes(a.confidence)?a.confidence:'unknown';
    const verdict=level==='unknown'?t('unknownCause'):t(level)+' · '+t(cause);
    block.append(el('span',verdict,'vj-verdict '+level));
    if(a.partial)block.append(el('span',t('partialEvidence'),'vj-partial'));
    const list=el('ul'),validDistance=n=>Number.isFinite(n)&&n>=0;
    function add(label,delta,distance,item){
      if(!Number.isFinite(delta))return;
      const parts=[label];
      if(typeof item==='string'&&/^[\w\[\]][\w\[\] .-]{0,95}$/.test(item)&&!/\d{15}/.test(item))parts.push(item);
      const seconds=Math.round(Math.abs(delta)),sign=delta>0?'+':delta<0?'-':'';
      const pad=n=>String(n).padStart(2,'0');
      parts.push(sign+(seconds>=60?[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(pad).join(':')
        :seconds+(lang()==='ru'?' с':' s')));
      if(validDistance(distance))parts.push(distanceFormat.format(distance)+(lang()==='ru'?' м':' m'));
      list.append(el('li',parts.join(' · ')));
    }
    if(Array.isArray(a.evidence))for(const e of a.evidence){
      if(eventKeys.has(e?.kind))add(t(e.kind==='delete-command'?'commandLogged':e.kind),e.deltaSeconds,e.distanceMeters,e.item);
    }
    const last=a.lastVehicle,nearby=a.nearby;
    if(validDistance(last?.secondsAgo))add(t('lastPosition'),-last.secondsAgo,last.distanceMeters);
    const player=validDistance(nearby?.nearestMeters)&&Number.isFinite(nearby.sampleDeltaSeconds);
    if(player)add(t('nearestPlayer'),nearby.sampleDeltaSeconds,nearby.nearestMeters);
    if(list.childElementCount){
      const details=el('details'),key=JSON.stringify([r.id,r.entityId,r.at,r.kind]);
      details.dataset.event=key;
      details.open=opened.has(key);
      details.append(el('summary',t('evidence')),el('small',t('reference')),list);
      if(player)details.append(el('small',t('nearbyNote')));
      block.append(details);
    }
    return block;
  }
  function render(){
    for(const [k,b] of buttons){b.textContent=t(k)+(result?` · ${k==='all'?Object.values(result.counts||{}).reduce((a,b)=>a+b,0):result.counts?.[k]||0}`:'');b.classList.toggle('active',category===k);b.setAttribute('aria-pressed',String(category===k));}
    for(const key of ['disappeared'])buttons.get(key).disabled=!result||!Object.prototype.hasOwnProperty.call(result.counts||{},key);
    const fragment=document.createDocumentFragment();
    const opened=new Set([...rows.querySelectorAll('.vj-analysis details[open]')].map(n=>n.dataset.event));
    const distanceFormat=new Intl.NumberFormat(lang(),{maximumFractionDigits:1});
    for(const r of result?.rows||[]) {
      const row=el('article','','vj-row'),art=el('div'),model=window.ScumVehicleIcons?.resolve(vehicleAsset(r.asset));
      if(model)art.innerHTML=window.ScumVehicleIcons.html({asset:vehicleAsset(r.asset)});else art.append(el('span','?','vj-unknown-art'));
      const info=el('div'),owner=el('div'),position=el('div');
      info.append(el('strong',window.ScumVehicleIcons?.label?.(vehicleAsset(r.asset))||window.ScumVehicleIcons?.resolve(vehicleAsset(r.asset))?.name||r.asset||t('title')),copy(`ID: ${r.entityId}`));
      info.lastChild.onclick=()=>window.ScumNedUI.copy(r.entityId).then(()=>toast(window.ScumNedUI.text('copied'))).catch(()=>toast(window.ScumNedUI.text('copyFailed')));
      const spawn=r.reason==='spawn-failed-correlated';
      const rentalReason=['rental-expired','welcome-expired','rental-return','welcome-return'].includes(r.reason);
      const outcome=r.analysis?.outcome;
      const clarified=['exploded','destroyed','sold','deleted'].includes(outcome)&&outcome!==r.kind;
      const badge=clarified?outcome:spawn?'spawnReason':words[r.reason]?r.reason:r.kind;
      info.append(el('span',t(badge),`vj-badge ${r.kind}`),el('time',journalTime(r.at)));
      if(r.reason==='delete-command')info.append(el('small',t('commandNote')));
      if(r.kind==='disappeared'&&!clarified)info.append(el('small',t(spawn?'spawnNote':r.reason==='delete-command-correlated'?'delayedNote':'disappearanceNote')));
      if(r.kind==='recovered')info.append(el('small',t('recoveredNote')));
      if(r.kind==='recovered'||r.kind==='recovery'){
        if(r.reason==='recovery-pending'||r.reason==='recovery-retrying')info.append(el('small',t('retryNote')));
        if(r.recoveryFailures>0)info.append(el('small',`${t('retryCount')}: ${r.recoveryFailures}`));
        for(const [field,label] of [['recoveryLastAttempt','retryLast'],['recoveryNextRetry','retryNext']])if(r[field]>0)info.append(el('small',`${t(label)}: ${journalTime(r[field])}`));
        if(r.durationMs>0)info.append(el('small',`${t('recoveryTime')}: ${(r.durationMs/1000).toFixed(1)}`));
        info.append(el('small',t('recoveryClock')));
      }
      if(r.kind==='missing'&&!clarified)info.append(el('small',t('missingNote')));
      if(r.kind==='reappeared')info.append(el('small',t('returnedNote')));
      for(const [field,label] of [['lastSeen',['recovered','recovery'].includes(r.kind)?'recoveryStart':'lastSeen'],['missingSince','missingSince'],['seenAgain','returnedAt']])if(r[field]>0)info.append(el('small',`${t(label)}: ${journalTime(r[field])}`));
      if(r.source)info.append(el('small',`${t('source')}: ${r.source}`,'vj-source'));
      if(r.evidenceSource)info.append(el('small',`${t('source')}: ${r.evidenceSource}${r.evidenceAt?' · '+journalTime(r.evidenceAt):''}`,'vj-source'));
      owner.append(el('small',t(r.contextAt?'snapshotOwner':'owner')),el('strong',r.ownerName||(r.ownerKnown&&!r.ownerSteamId?t('unowned'):t('notRecorded'))));
      if(r.contextAt)owner.append(el('small',journalTime(r.contextAt)));
      if(r.ownerSteamId)owner.append(copy(r.ownerSteamId));
      if(r.actorSteamId && (r.kind==='stolen'||r.kind==='deleted'||r.reason==='delete-command-correlated'))owner.append(el('small',`${t(rentalReason?'renter':r.reason.startsWith('delete-command')?'commandActor':'actor')}: ${r.actorName||r.actorSteamId}`));
      position.append(el('small',t('coords')),el('strong',r.sector||'—'));
      if(r.position)position.append(copy(`X=${r.x} Y=${r.y} Z=${r.z}`));else position.append(el('span',t('notRecorded')));
      row.append(art,info,owner,position);
      if(r.analysis&&typeof r.analysis==='object')row.append(analysisBlock(r,opened,distanceFormat));
      fragment.append(row);
    }
    if(result&&!result.rows.length)fragment.append(el('p',result.loading?t('indexing'):t('empty'),'vj-empty'));
    rows.replaceChildren(fragment);
    count.textContent=result?`${result.total?offset+1:0}–${Math.min(offset+100,result.total)} / ${result.total}`:'';
    prev.disabled=!!pending||offset===0;next.disabled=!!pending||!result||offset+100>=result.total;
  }
  function vehicleAsset(value){return String(value||'').replace(/_ES$/,'').replace(/_C$/,'');}
  function changed(){clearTimeout(timer);sequence++;result=null;render();refresh();}
  search.addEventListener('input',()=>{clearTimeout(timer);sequence++;result=null;offset=0;render();timer=setTimeout(refresh,300);});
  sectors.onchange=()=>{offset=0;changed();};
  async function refresh(){
    if(!visible())return;
    const current=context();if(current!==scope){scope=current;sequence++;result=null;offset=0;sectorOptions();sectors.value='';render();}
    if(pending?.sequence===sequence)return pending.work;
    const job={sequence};pending=job;
    job.work=readJournal(current,sequence).finally(()=>{
      if(pending!==job)return;
      pending=null;
      if(current!==context()){result=null;status.textContent='';scope='';}
      render();
    });
    return job.work;
  }
  async function readJournal(current,request){
    const query=search.value.trim();status.textContent=t('loading');prev.disabled=next.disabled=true;
    try {
      const data=await api('/api/vehicle-journal?'+new URLSearchParams({category,sector:sectors.value,q:query,offset:String(offset),limit:'100'}),{timeoutMs:12000});
      if(current!==context()||request!==sequence)return;
      if(!data||data.schemaVersion!==1||!Array.isArray(data.rows))throw new Error('unsupported');
      sectorOptions(Array.isArray(data.southSectors)&&data.southSectors.length===121?data.southSectors:stock);
      result=data;
      status.textContent=status.dataset.lastResult=journalStatus(data);
    }catch(error){
      if(current!==context()||request!==sequence)return;
      status.textContent=/unknown api|unsupported|404/i.test(error.message)?t('pending'):t('error');
      return false;
    }
  }
  const originalTab=setAuditTab,originalRefresh=refreshAudit;
  setAuditTab=function(value){
    selected=value==='vehicles';root.hidden=!selected;
    oldChildren.forEach(n=>{if(selected){if(n.dataset.vjHidden===undefined)n.dataset.vjHidden=String(n.hidden);n.hidden=true;}else if(n.dataset.vjHidden!==undefined){n.hidden=n.dataset.vjHidden==='true';delete n.dataset.vjHidden;}});
    if(!selected){tab.classList.remove('active');tab.setAttribute('aria-selected','false');return originalTab(value);}
    state.auditTab='vehicles';tabs.querySelectorAll('[data-audit-tab]').forEach(n=>{n.classList.toggle('active',n===tab);n.setAttribute('aria-selected',String(n===tab));});refresh();
  };
  refreshAudit=async function(){
    if(!selected)return originalRefresh();
    if(await refresh()===false)throw Error(status.textContent);
  };tab.onclick=()=>setAuditTab('vehicles');
  function localize(){tab.textContent=t('title');searchLabel.firstChild.textContent=t('search');search.placeholder=t('search');sectors.options[0].textContent=t('all');sectorLabel.firstChild.textContent=t('sector');prev.textContent=t('prev');next.textContent=t('next');note.textContent=t('note');if(result&&scope===context()&&status.textContent===status.dataset.lastResult)status.textContent=status.dataset.lastResult=journalStatus(result);render();}
  // The audit page owns passive refresh and visibility changes.
  window.addEventListener('scumned:panel-ui-language',localize);
  localize();window.ScumVehicleJournal={refresh};
})();
