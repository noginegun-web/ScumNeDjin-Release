"""ScumNeDjin setup and operator client. Network and hashing stay off Tk's thread."""
from contextlib import nullcontext
from dataclasses import dataclass, replace
from pathlib import Path
from queue import Empty, Queue
import sys
import threading
import tkinter as tk
from tkinter import filedialog, messagebox, ttk
import webbrowser

BASE = Path(__file__).resolve().parent
sys.path.insert(0, str(BASE))
import direct
import hosting
import install
from localfiles import LocalFiles
import panel
import secureftp

PROTOCOLS = {"FTPS": "ftps", "SFTP": "sftp", "Локальная папка": "local"}
CANCELLED = "Отменено. Файлы сервера не изменены."


class BrowserRequest(hosting.Request):
    # Idle browser connections must not block a requested disconnect.
    timeout = 8


@dataclass(frozen=True, repr=False)
class Options:
    protocol: str
    root: str
    host: str = ""
    port: int = 0
    user: str = ""
    known_hosts: Path | None = None
    ca: Path | None = None
    game_only: bool = True
    open_runtime: bool = False
    local_ip: str = ""
    process_shop: bool = False
    process_gamestores: bool = False


def options(protocol, root, host="", port="", user="", trust="", game_only=None, open_runtime=False, local_ip=""):
    root, host, user, trust = (s.strip() for s in (root, host, user, trust))
    if game_only is None:
        game_only = protocol != "local"
    if protocol == "local":
        if not Path(root).is_absolute():
            raise panel.Problem("Выберите локальную папку SCUM с Binaries и Saved.")
        return Options(protocol, root, game_only=game_only, open_runtime=open_runtime)
    if protocol not in ("ftps", "sftp") or not host or not user:
        raise panel.Problem("Укажите протокол, адрес хостинга и логин.")
    if not port.isascii() or not port.isdigit() or len(port) > 5 or not 1 <= int(port) <= 65535:
        raise panel.Problem("Порт должен быть числом от 1 до 65535.")
    try:
        hosting.remote_folder(root)
    except ValueError:
        raise panel.Problem("Укажите полный путь на хостинге, например /server/SCUM.") from None
    if protocol == "sftp" and not trust:
        raise panel.Problem("Для SFTP выберите known_hosts с проверенным ключом хостинга.")
    path = Path(trust) if trust else None
    local_ip = local_ip.strip() if protocol == "ftps" else ""
    try:
        secureftp.source_address(local_ip)
    except ValueError:
        raise panel.Problem("Укажите IPv4 сетевого адаптера этого компьютера или оставьте поле пустым.") from None
    return Options(protocol, root, host, int(port), user,
                   path if protocol == "sftp" else None, path if protocol == "ftps" else None,
                   game_only, open_runtime, local_ip)


def session(opts, password, stop, report, shop_key="", gamestores_key=""):
    if opts.protocol == "local" and not opts.game_only:
        launcher = Path(opts.root) / "ScumNeDjin" / "Start-Local.cmd"
        if not launcher.is_file():
            raise panel.Problem("Не найден Start-Local.cmd. Проверьте папку установленной панели.")
        return f"Для локальной панели запустите файл\n{launcher}"
    if opts.protocol == "local":
        try:
            manager = nullcontext(LocalFiles(opts.root))
        except (OSError, ValueError):
            raise panel.Problem("Проверьте папку SCUM, установку мода и доступ к Binaries/Win64/nedjin_bridge.") from None
    else:
        manager = hosting.connect(opts.protocol, opts.host, opts.port, opts.user, password, opts.root,
                                  opts.known_hosts, opts.ca, game_only=opts.game_only, local_ip=opts.local_ip)
    with manager as remote:
        del password
        link = direct.Direct(remote, BASE / "modules.json") if opts.game_only else hosting.Link(remote)
        if opts.game_only and shop_key:
            link.wargm_key = shop_key
        if opts.game_only and gamestores_key:
            link.gamestores_key = gamestores_key
        folder = BASE / "wwwroot"
        with hosting.start(link, folder if folder.is_dir() else BASE.parent / "wwwroot") as server:
            if stop.is_set():
                return "Подключение отменено."
            # Finish active requests before releasing the file transport.
            server.RequestHandlerClass = BrowserRequest
            server.daemon_threads = False
            server.timeout = .2
            if not webbrowser.open(server.origin + "/#" + server.session):
                raise panel.Problem("Не удалось открыть браузер по умолчанию.")
            report("Панель открыта в браузере. Оставьте это окно открытым до конца работы.")
            workers = []
            try:
                if opts.process_shop and opts.game_only and shop_key:
                    import settlement
                    workers.append(threading.Thread(target=settlement.poll, args=(link,stop,report),
                                                    kwargs={"player_requests":True}))
                if opts.process_gamestores and opts.game_only and gamestores_key:
                    import gamestores
                    workers.append(threading.Thread(target=gamestores.poll, args=(link,stop,report)))
                for worker in workers:
                    worker.start()
                while not stop.is_set():
                    server.handle_request()
            finally:
                if workers:
                    stop.set()
                    for worker in workers:
                        if worker.ident is not None:
                            worker.join()
    return "Панель отключена."


def perform(action, opts, password, stop, report, confirm, shop_key="", gamestores_key=""):
    if opts.protocol != "local" and not password:
        raise panel.Problem("Введите пароль файлового доступа.")
    if action == "connect":
        if opts.process_shop and not shop_key:
            raise panel.Problem("Для автоматической выдачи введите ключ проекта WarGM.")
        if opts.process_gamestores and not gamestores_key:
            raise panel.Problem("Для обработки заказов GameStores введите ключ магазина.")
        if (shop_key or gamestores_key) and not opts.game_only:
            raise panel.Problem("Ключ мастера предназначен для подключения в режиме «Только мод».")
        return session(opts, password, stop, report, shop_key, gamestores_key)
    if action not in ("check", "install"):
        raise ValueError("Unknown operation")
    report("Сверяю состав комплекта и контрольные суммы…")
    plan = install.inspect_bundle(BASE.parent, game_only=opts.game_only, open_runtime=opts.open_runtime)
    if stop.is_set():
        return CANCELLED
    manager = (nullcontext(install.Local(opts.root)) if opts.protocol == "local"
               else install.remote(opts, password))
    with manager as target:
        native = install.has_native(plan)
        if native:
            report("Сверяю версию SCUMServer.exe для гаража и защиты транспорта. Потребуется прочитать 125 МиБ.")
        found = install.preflight(target, open_runtime=opts.open_runtime, native=native)
        if stop.is_set():
            return CANCELLED
        summary = f"Проверено файлов — {len(plan)}. Объём — {sum(row[3] for row in plan):,} байт."
        if native:
            summary += ("\nВерсия SCUMServer.exe подходит. Будут установлены шесть DLL. После запуска работают "
                        "защита контейнеров и повторная загрузка транспорта. Гараж и чтение сохранения "
                        "используются при обращении. Охоту можно включить отдельно в настройках.")
            if opts.open_runtime:
                summary += "\nТакже будет установлен открытый UE4SS 4.0.0."
        elif opts.open_runtime:
            summary += "\nВыбрана установка открытого UE4SS 4.0.0. Совместимость с версией SCUM не подтверждена."
        elif found is None:
            summary += "\nПапка модов не найдена. Без совместимого UE4SS игра не запустит мод."
        if action == "check":
            return summary + "\nПапка подходит для первой установки. Записи не было. Запуск модов не проверен."
        location = opts.root if opts.protocol == "local" else f"{opts.host}:{opts.port}  {opts.root}"
        mode = "Только мод и настройки" if opts.game_only else "Мод, настройки и приложение панели"
        if not confirm(f"{location}\n{mode}\n{summary}") or stop.is_set():
            return CANCELLED
        install.install(target, plan, write=True, report=report, open_runtime=opts.open_runtime)
    if opts.protocol == "local" and not opts.game_only:
        return "Запустите сервер и откройте SCUM → ScumNeDjin → Start-Local.cmd."
    extra = "" if opts.game_only else " Запустите на хостинге и приложение панели."
    return "Файлы проверены. Запустите сервер с модом." + extra + " Затем нажмите «Подключиться»."


class Wizard:
    def __init__(self, window):
        self.window = window
        self.queue = Queue()
        self.stop = threading.Event()
        self.decision = threading.Event()
        self.busy = self.closing = self.writing = False
        window.title("ScumNeDjin  ·  MOD+ и MIDWAY")
        window.protocol("WM_DELETE_WINDOW", self.close)
        body = ttk.Frame(window, padding=18)
        body.pack(fill="both", expand=True)
        body.columnconfigure(1, weight=1)
        ttk.Label(body, text="Панель сервера SCUM", font=("Segoe UI", 16, "bold")).grid(
            row=0, columnspan=3, sticky="w")
        ttk.Label(body, text="Для первой установки проверьте папку SCUM. Если мод уже работает, подключитесь.").grid(
            row=1, columnspan=3, sticky="w", pady=(3, 12))
        self.mode = ttk.Combobox(body, values=tuple(PROTOCOLS), state="readonly")
        self.mode.current(0)
        self.mode.grid(row=2, column=1, sticky="ew")
        ttk.Label(body, text="Подключение").grid(row=2, column=0, sticky="w")
        self.mode.bind("<<ComboboxSelected>>", self.configure)
        self.fields = {}
        for i, (name, title) in enumerate([("host", "Адрес без протокола"), ("port", "Порт"),
                ("user", "Логин"), ("password", "Пароль"), ("root", "Папка SCUM"),
                ("trust", "Доверие")], 3):
            label = ttk.Label(body, text=title)
            label.grid(row=i, column=0, sticky="w", padx=(0, 15))
            field = ttk.Entry(body, width=40, show="*" if name == "password" else "", exportselection=False)
            field.grid(row=i, column=1, sticky="ew", pady=3)
            self.fields[name] = field
        self.trust_label = label
        ttk.Label(body, text="Мой IPv4 для FTPS").grid(row=9, column=0, sticky="w")
        self.fields["local_ip"] = ttk.Entry(body, width=40, exportselection=False)
        self.fields["local_ip"].grid(row=9, column=1, sticky="ew", pady=3)
        ttk.Label(body, text="необязательно").grid(row=9, column=2, padx=(8, 0))
        self.directory = ttk.Button(body, text="Обзор…", command=lambda: self.browse("root"))
        self.directory.grid(row=7, column=2, padx=(8, 0))
        self.key = ttk.Button(body, text="Файл…", command=lambda: self.browse("trust"))
        self.key.grid(row=8, column=2, padx=(8, 0))
        self.only = tk.BooleanVar(value=True)
        self.toggle = ttk.Checkbutton(body, text="Только мод, без отдельного приложения .NET на сервере",
                                      variable=self.only, command=self.configure)
        self.toggle.grid(row=10, columnspan=3, sticky="w", pady=(9, 3))
        self.runtime = tk.BooleanVar(value=False)
        self.runtime_toggle = ttk.Checkbutton(body, text="Установить открытый UE4SS 4.0.0 на чистый сервер Windows",
                                              variable=self.runtime)
        self.runtime_toggle.grid(row=11, columnspan=3, sticky="w")
        self.hint = ttk.Label(body, wraplength=535)
        ttk.Label(body, text="Ключ WarGM для ПК").grid(row=12, column=0, sticky="w")
        self.fields["shop_key"] = ttk.Entry(body, width=40, show="*", exportselection=False)
        self.fields["shop_key"].grid(row=12, column=1, sticky="ew", pady=3)
        ttk.Label(body, text="необязательно").grid(row=12, column=2, padx=(8, 0))
        self.auto_shop = tk.BooleanVar(value=False)
        self.shop_toggle = ttk.Checkbutton(body, text="Обрабатывать /wargm и автовыдачу по настройкам WarGM",
                                          variable=self.auto_shop)
        self.shop_toggle.grid(row=13, columnspan=3, sticky="w")
        ttk.Label(body, text="Ключ GameStores для ПК").grid(row=14,column=0,sticky="w")
        self.fields["gamestores_key"]=ttk.Entry(body,width=40,show="*",exportselection=False)
        self.fields["gamestores_key"].grid(row=14,column=1,sticky="ew",pady=3)
        ttk.Label(body,text="необязательно").grid(row=14,column=2,padx=(8,0))
        self.auto_gamestores=tk.BooleanVar(value=False)
        self.gs_toggle=ttk.Checkbutton(body,text="Обрабатывать /pay и автовыдачу по настройкам GameStores",
                                       variable=self.auto_gamestores)
        self.gs_toggle.grid(row=15,columnspan=3,sticky="w")
        self.hint.grid(row=16, columnspan=3, sticky="w", pady=4)
        actions = ttk.Frame(body)
        actions.grid(row=17, columnspan=3, sticky="ew", pady=10)
        self.buttons = []
        for action, text in (("check", "Проверить"), ("install", "Установить"), ("connect", "Подключиться")):
            button = ttk.Button(actions, text=text, command=lambda a=action: self.begin(a))
            button.pack(side="left", padx=(0, 6))
            self.buttons.append(button)
        self.cancel = ttk.Button(actions, text="Отменить", state="disabled", command=self.stop.set)
        self.cancel.pack(side="right")
        self.status = ttk.Label(body, text="Пароль не сохраняется. Введите его перед каждой операцией.",
                                wraplength=530, justify="left")
        self.status.grid(row=18, columnspan=3, sticky="nw")
        window.minsize(615, 630)
        self.configure()
        window.after(80, self.poll)

    def put(self, key, value):
        entry = self.fields[key]
        entry.configure(state="normal")
        entry.delete(0, "end")
        entry.insert(0, value)

    def browse(self, key):
        selected = filedialog.askdirectory() if key == "root" else filedialog.askopenfilename()
        if selected:
            self.put(key, selected)

    def configure(self, event=None):
        protocol = PROTOCOLS[self.mode.get()]
        local = protocol == "local"
        if not self.busy and (event is not None or not self.fields["port"].get()):
            self.put("port", "22" if protocol == "sftp" else "21")
            self.put("trust", "")
            self.put("local_ip", "")
            self.put("password", "")
            self.put("root", "" if local else "/SCUM")
            self.only.set(not local)
            self.runtime.set(False)
        self.trust_label.configure(text="known_hosts" if protocol == "sftp" else "Сертификат")
        hint = {"ftps": "Оставьте поле пустым для системного доверия. Можно выбрать CA в PEM или проверенный .cer самого сервера.",
                "sftp": "Для SFTP нужен Paramiko и файл known_hosts с проверенным ключом сервера.",
                "local": ("Выберите папку SCUM с Binaries и Saved. Запустите сервер с модом и нажмите «Подключиться»."
                          if self.only.get() else "Выберите папку с Binaries и Saved. Панель .NET запускается через Start-Local.cmd.")}
        self.hint.configure(text=hint[protocol])
        self.mode.configure(state="disabled" if self.busy else "readonly")
        self.runtime_toggle.configure(state="disabled" if self.busy else "normal")
        if not self.only.get() or event is not None:
            self.put("shop_key", "")
            self.put("gamestores_key", "")
            self.auto_shop.set(False)
            self.auto_gamestores.set(False)
        self.shop_toggle.configure(state="normal" if not self.busy and self.only.get() else "disabled")
        self.gs_toggle.configure(state="normal" if not self.busy and self.only.get() else "disabled")
        for field, widget in self.fields.items():
            disabled = self.busy or (local and field not in ("root", "shop_key","gamestores_key")) or (field == "local_ip" and protocol != "ftps")
            disabled = disabled or (field in ("shop_key","gamestores_key") and not self.only.get())
            widget.configure(state="disabled" if disabled else "normal")
        self.key.configure(state="disabled" if self.busy or local else "normal")
        self.toggle.configure(state="disabled" if self.busy else "normal")
        self.directory.configure(state="normal" if local and not self.busy else "disabled")
        for button in self.buttons:
            button.configure(state="disabled" if self.busy else "normal")
        self.cancel.configure(state="normal" if self.busy and not self.writing else "disabled")

    def begin(self, action):
        if self.busy:
            return
        values = {k: entry.get() for k, entry in self.fields.items()}
        password = values.pop("password")
        shop_key = values.pop("shop_key").strip()
        gs_key = values.pop("gamestores_key").strip()
        try:
            opts = options(PROTOCOLS[self.mode.get()], game_only=self.only.get(),
                           open_runtime=self.runtime.get(), **values)
            opts = replace(opts, process_shop=action=="connect" and opts.game_only and self.auto_shop.get(),
                           process_gamestores=action=="connect" and opts.game_only and self.auto_gamestores.get())
        except panel.Problem as error:
            self.status.configure(text=str(error))
            return
        self.put("password", "")
        self.put("shop_key", "")
        self.put("gamestores_key", "")
        self.auto_shop.set(False)
        self.auto_gamestores.set(False)
        self.stop.clear()
        self.decision.clear()
        self.busy = True
        self.configure()
        self.cancel.configure(text="Отключиться" if action == "connect" else "Отменить")
        self.status.configure(text="Подождите…")
        threading.Thread(target=self.worker, args=(action,opts,password,shop_key if action=="connect" else "",
                                                  gs_key if action=="connect" else "")).start()

    def confirm(self, summary):
        self.queue.put(("confirm", summary))
        self.decision.wait()
        return self.writing

    def worker(self, action, opts, password, shop_key="", gs_key=""):
        try:
            result = perform(action, opts, password, self.stop,
                             lambda text: self.queue.put(("info", text)), self.confirm, shop_key, gs_key)
        except Exception as error:
            result = (str(error) if isinstance(error, (panel.Problem, hosting.Problem)) else
                      "Не удалось выполнить операцию. Проверьте комплект, адрес, доступ, ключи и путь к SCUM.")
            if self.writing:
                result += "\nНе запускайте сервер. Проверьте файлы и восстановите состояние из копии."
        self.queue.put(("done", result))

    def poll(self):
        while True:
            try:
                kind, text = self.queue.get_nowait()
            except Empty:
                break
            if kind == "confirm":
                self.writing = not self.stop.is_set() and messagebox.askyesno(
                    "Подтвердите установку", text + "\n\nПодтверждаю, что сервер чистый и остановлен, "
                    "хостинг разрешает моды и есть резервная копия.\n\nЗаписать файлы сейчас?",
                    default="no", parent=self.window)
                self.configure()
                self.decision.set()
                continue
            self.status.configure(text=text)
            if kind == "done":
                self.busy = self.writing = False
                if self.closing:
                    self.window.destroy()
                    return
                self.configure()
        self.window.after(80, self.poll)

    def close(self):
        if self.writing:
            self.status.configure(text="Дождитесь окончания записи и проверки файлов.")
        elif self.busy:
            self.closing = True
            self.stop.set()
            self.status.configure(text="Завершаю операцию…")
        else:
            self.window.destroy()


if __name__ == "__main__":
    root = tk.Tk()
    Wizard(root)
    root.mainloop()
