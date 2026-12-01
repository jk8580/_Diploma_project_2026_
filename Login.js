"use strict";
(() => {

    const USERS_KEY = "DB_users";

    const DEFAULT_USERS = [
        {
            username: "developer",
            password: "123",
            role: "Розробний"
        },
        {
            username: "leadofdepartment",
            password: "111",
            role: "Начальник відділу"
        },
        {
            username: "user1",
            password: "222",
            role: "Молодший спеціалість"
        },
        {
            username: "user2",
            password: "333",
            role: "Старший спеціаліст"
        }
    ];

    const loginForm = document.getElementById("loginForm");
    const loginError = document.getElementById("loginError");

    const loginUsername = document.getElementById("loginUsername");
    const loginPassword = document.getElementById("loginPassword");

    function getUsers() {
        let users = [];

        try {
            const savedUsers = localStorage.getItem(USERS_KEY);

            if (savedUsers) {
                const parsed = JSON.parse(savedUsers);

                if (Array.isArray(parsed)) {
                    users = parsed;
                }
            }

        } catch (error) {
            console.error("Помилка читання користувачів:", error);
        }

        DEFAULT_USERS.forEach(defaultUser => {

            const exists = users.some(user =>
                String(user.username).toLowerCase() ===
                defaultUser.username.toLowerCase()
            );

            if (!exists) {
                users.push(defaultUser);
            }

        });

        try {
            localStorage.setItem(
                USERS_KEY,
                JSON.stringify(users)
            );
        } catch (error) {
            console.error("Помилка збереження користувачів:", error);
        }

        return users;
    }

    function clearError() {
        loginError.textContent = "";
    }
    loginForm.addEventListener("submit", event => {

        event.preventDefault();

        clearError();

        const username = loginUsername.value.trim();
        const password = loginPassword.value;

        if (!username || !password) {
            loginError.textContent =
                "Заповніть логін і пароль.";
            return;
        }

        const users = getUsers();

        const user = users.find(item =>
            String(item.username).toLowerCase() ===
            username.toLowerCase()
        );

        if (!user || user.password !== password) {
            loginError.textContent =
                "Неправильний логін або пароль.";
            return;
        }

        try {

            sessionStorage.removeItem("DB_session");
            sessionStorage.removeItem("DB_currentUser");
            sessionStorage.removeItem("DB_userRole");

            sessionStorage.setItem("DB_session", "true");
            sessionStorage.setItem("DB_currentUser", user.username);
            sessionStorage.setItem("DB_userRole", user.role || "user");

            if (
                sessionStorage.getItem("DB_session") !== "true" ||
                !sessionStorage.getItem("DB_currentUser")
            ) {
                throw new Error("Не вдалося створити сеанс.");
            }

            window.location.replace("Data Base.html");

        } catch (error) {

            console.error("Помилка авторизації:", error);

            loginError.textContent =
                "Не вдалося виконати вхід. Спробуйте ще раз.";

        }

    });
    getUsers();

    loginForm.addEventListener("input", clearError);

})();
