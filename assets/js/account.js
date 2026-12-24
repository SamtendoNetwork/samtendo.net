
(() => {
    const API_BASE = "https://api.samtendo.net";
    const SESSION_KEY = "samtendo-act";
    const ACCESS_LEVEL_LABELS = new Map([
        [-1, "Banned"],
        [0, "Production"],
        [1, "Tester"],
        [2, "Mod"],
        [3, "Developer"]
    ]);
    const views = {
        login: document.querySelector("#login-view"),
        forgot: document.querySelector("#forgot-view"),
        reset: document.querySelector("#reset-view"),
        account: document.querySelector("#account-view")
    };
    class ApiError extends Error {
        constructor(message, status, payload) {
            super(message);
            this.name = "ApiError";
            this.status = status;
            this.payload = payload;
        }
    }

    function showView(name) {
        Object.entries(views).forEach(([viewName, element]) => {
            element.hidden = viewName !== name;
        });
    }

    function setMessage(id, text, isError) {
        const element = document.querySelector(`#${id}`);
        element.textContent = text;
        element.hidden = !text;
        element.classList.toggle("error", Boolean(isError));
    }

    function session() {
        const stored = localStorage.getItem(SESSION_KEY);
        if (!stored) return null;

        try {
            const value = JSON.parse(stored);
            if (typeof value.accessToken === "string" && typeof value.refreshToken === "string") {
                return value;
            }
        } catch (error) {
            console.error("Could not read the saved account session.", error);
        }

        localStorage.removeItem(SESSION_KEY);
        return null;
    }

    function saveSession(tokens) {
        if (typeof tokens.access_token !== "string" || typeof tokens.refresh_token !== "string") {
            throw new Error("The account API returned an incomplete signin response.");
        }
        localStorage.setItem(SESSION_KEY, JSON.stringify({
            accessToken: tokens.access_token,
            refreshToken: tokens.refresh_token
        }));
    }

    async function request(path, options, accessToken) {
        const headers = new Headers(options.headers || {});
        if (options.body !== undefined) headers.set("Content-Type", "application/json");
        if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);

        let response;
        try {
            response = await fetch(`${API_BASE}${path}`, {
                ...options,
                headers,
                body: options.body === undefined ? undefined : JSON.stringify(options.body)
            });
        } catch (error) {
            throw new Error("Could not connect to the account API.");
        }

        const responseText = await response.text();
        let payload = null;
        if (responseText) {
            try {
                payload = JSON.parse(responseText);
            } catch (error) {
                if (!response.ok) {
                    throw new ApiError(`The account API returned HTTP ${response.status}.`, response.status, null);
                }
                throw new Error("The account API returned an unreadable response.");
            }
        }

        if (!response.ok) {
            const message = payload && typeof payload.error === "string"
                ? payload.error
                : `The account API returned HTTP ${response.status}.`;
            throw new ApiError(message, response.status, payload);
        }

        return payload;
    }

    async function refreshSession() {
        const current = session();
        if (!current) throw new Error("Your session has expired. Please sign in again.");
        const tokens = await request("/v1/login", {
            method: "POST",
            body: { grant_type: "refresh_token", refresh_token: current.refreshToken }
        });
        saveSession(tokens);
        return session();
    }

    async function authenticatedRequest(path, options) {
        const current = session();
        if (!current) throw new Error("Your session has expired. Please sign in again.");

        try {
            return await request(path, options, current.accessToken);
        } catch (error) {
            if (!(error instanceof ApiError) || error.message !== "Invalid or missing access token") {
                throw error;
            }
            const refreshed = await refreshSession();
            return request(path, options, refreshed.accessToken);
        }
    }

    function setText(id, value) {
        const element = document.querySelector(`#${id}`);
        element.textContent = value === null || value === undefined || value === "" ? "Not provided" : String(value);
    }

    function setCountry(value) {
        const element = document.querySelector("#account-country");
        const country = typeof value === "string" ? value.trim().toUpperCase() : "";
        if (!/^[A-Z]{2}$/.test(country)) {
            setText("account-country", value);
            return;
        }

        const flag = document.createElement("img");
        flag.className = "country-flag";
        flag.src = `https://iplookup.flagfox.net/images/h64/${country}.png`;
        flag.alt = `Flag of ${country}`;
        flag.loading = "lazy";
        flag.decoding = "async";
        element.replaceChildren(document.createTextNode(`${country} `), flag);
    }

    function clearAccount() {
        ["mii-name", "account-username", "account-pid", "account-created", "account-birthday", "account-gender", "account-country", "account-timezone", "account-email", "account-tier"].forEach((id) => {
            document.querySelector(`#${id}`).textContent = "";
        });
        document.querySelector("#mii-image").src = "/assets/images/NewSamtendoCircle.png";
    }

    function isSessionError(error) {
        return error instanceof ApiError
            && ["Invalid or missing access token", "Invalid or missing refresh token"].includes(error.message);
    }

    function showLoginForExpiredSession() {
        localStorage.removeItem(SESSION_KEY);
        clearAccount();
        setMessage("login-message", "Your session has expired. Please sign in again.", true);
        showView("login");
    }

    function displayDate(value) {
        if (!value) return "Not provided";
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString();
    }

    function showAccount(profile) {
        setText("mii-name", profile.mii && profile.mii.name);
        setText("account-username", profile.username);
        setText("account-pid", profile.pid);
        setText("account-created", displayDate(profile.creation_date));
        setText("account-birthday", displayDate(profile.birthdate));
        setText("account-gender", profile.gender);
        setCountry(profile.country);
        setText("account-timezone", profile.timezone && profile.timezone.name);
        setText("account-email", profile.email && profile.email.address);

        const tier = profile.connections && profile.connections.stripe && profile.connections.stripe.tier_name;
        const accessLevel = profile.access_level;
        const accountTier = document.querySelector("#account-tier");
        accountTier.textContent = ACCESS_LEVEL_LABELS.get(accessLevel) || tier || `Access level ${accessLevel}`;
        accountTier.classList.toggle("banned", accessLevel === -1);

        const pid = Number(profile.pid);
        if (Number.isSafeInteger(pid) && pid > 0) {
            const image = document.querySelector("#mii-image");
            image.src = `https://ffl.samtendo.net/mii/${pid}/png?width=144`;
        }

        showView("account");
    }

    async function loadAccount() {
        setMessage("login-message", "", false);
        try {
            const profile = await authenticatedRequest("/v1/user", { method: "GET" });
            showAccount(profile);
        } catch (error) {
            if (isSessionError(error)) {
                showLoginForExpiredSession();
                return;
            }

            setMessage("login-message", error.message, true);
            showView("login");
        }
    }

    document.querySelector("#login-form").addEventListener("submit", async (event) => {
        event.preventDefault();
        const formElement = event.currentTarget;
        const form = new FormData(formElement);
        const button = formElement.querySelector("button");
        button.disabled = true;
        setMessage("login-message", "", false);
        try {
            const tokens = await request("/v1/login", {
                method: "POST",
                body: {
                    grant_type: "password",
                    username: form.get("username"),
                    password: form.get("password")
                }
            });
            saveSession(tokens);
            formElement.reset();
            await loadAccount();
        } catch (error) {
            setMessage("login-message", error.message, true);
        } finally {
            button.disabled = false;
        }
    });

    document.querySelector("#forgot-form").addEventListener("submit", async (event) => {
        event.preventDefault();
        const formElement = event.currentTarget;
        const form = new FormData(formElement);
        const button = formElement.querySelector("button");
        if (typeof hcaptcha === "undefined") {
            setMessage("forgot-message", "CAPTCHA is still loading. Please try again.", true);
            return;
        }

        const captcha = hcaptcha.getResponse();

        if (!captcha) {
            setMessage("forgot-message", "Please complete the CAPTCHA.", true);
            return;
        }

        button.disabled = true;
        setMessage("forgot-message", "", false);

        try {
            await request("/v1/forgot-password", {
                method: "POST",
                body: {
                    input: form.get("input"),
                    hCaptchaResponse: captcha
                }
            });

            formElement.reset();
            hcaptcha.reset();
            setMessage("forgot-message", "If there's an SNID with matching info, reset instructions will be sent to its email address.", false);
        } catch (error) {
            hcaptcha.reset();
            setMessage("forgot-message", error.message, true);
        } finally {
            button.disabled = false;
        }
    });

    document.querySelector("#reset-form").addEventListener("submit", async (event) => {
        event.preventDefault();
        const formElement = event.currentTarget;
        const form = new FormData(formElement);
        const password = form.get("password");
        const confirmation = form.get("password_confirm");
        if (password !== confirmation) {
            setMessage("reset-message", "The passwords do not match.", true);
            return;
        }

        const token = new URLSearchParams(window.location.search).get("token");
        if (!token) {
            setMessage("reset-message", "The reset link is missing its token. Request a new reset email.", true);
            return;
        }

        const button = formElement.querySelector("button");
        button.disabled = true;
        setMessage("reset-message", "", false);
        try {
            await request("/v1/reset-password", {
                method: "POST",
                body: {
                    password,
                    password_confirm: confirmation,
                    token
                }
            });
            localStorage.removeItem(SESSION_KEY);
            formElement.reset();
            window.history.replaceState(null, "", "/account.html");
            setMessage("login-message", "Your password was reset. Sign in with your new password.", false);
            showView("login");
        } catch (error) {
            setMessage("reset-message", error.message, true);
        } finally {
            button.disabled = false;
        }
    });

    document.querySelector("#logout-button").addEventListener("click", () => {
        localStorage.removeItem(SESSION_KEY);
        clearAccount();
        setMessage("login-message", "", false);
        showView("login");
    });

    window.addEventListener("storage", (event) => {
        if (event.key !== SESSION_KEY) return;

        if (event.newValue) {
            showView("login");
            loadAccount();
        } else {
            clearAccount();
            setMessage("login-message", "You have been logged out.", false);
            showView("login");
        }
    });

    const query = new URLSearchParams(window.location.search);
    if (query.has("token")) {
        showView("reset");
    } else if (query.has("forgot")) {
        showView("forgot");
    } else if (session()) {
        showView("login");
        loadAccount();
    } else {
        showView("login");
    }
})();
