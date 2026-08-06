/* Toasts confirm; inline errors correct. Never the reverse. */
import React from "react";
import { Toast } from "../ds/baseplate.jsx";
import { uid } from "../lib/util.js";

const ToastContext = React.createContext(function () {});

export function ToastProvider({ children }) {
  const [items, setItems] = React.useState([]);

  const push = React.useCallback(function (title, message, variant) {
    const id = uid("toast");
    setItems(function (list) {
      return list.concat([{ id: id, title: title, message: message, variant: variant || "accent" }]);
    });
    setTimeout(function () {
      setItems(function (list) {
        return list.filter(function (t) {
          return t.id !== id;
        });
      });
    }, 4800);
  }, []);

  function dismiss(id) {
    setItems(function (list) {
      return list.filter(function (t) {
        return t.id !== id;
      });
    });
  }

  return (
    <ToastContext.Provider value={push}>
      {children}
      {items.length ? (
        <div className="bp-toast-stack">
          {items.map(function (t) {
            return (
              <Toast
                key={t.id}
                title={t.title}
                message={t.message}
                variant={t.variant}
                onClose={function () {
                  dismiss(t.id);
                }}
              />
            );
          })}
        </div>
      ) : null}
    </ToastContext.Provider>
  );
}

export function useToast() {
  return React.useContext(ToastContext);
}
