from __future__ import annotations

import logging
import smtplib
from email.message import EmailMessage

from app.core.config import Settings

logger = logging.getLogger(__name__)


def send_password_reset_email(
    cfg: Settings,
    *,
    to_email: str,
    username: str,
    reset_url: str,
    ttl_minutes: int,
) -> bool:
    """Send a single-use password reset link via SMTP. Returns True if sent."""
    if not cfg.smtp_configured:
        return False

    msg = EmailMessage()
    msg["Subject"] = "Сброс пароля — ЕГЭ-2026 Банк ФИПИ"
    msg["From"] = cfg.smtp_from_email.strip()
    msg["To"] = to_email.strip()
    msg.set_content(
        f"Здравствуйте, {username}!\n\n"
        "Мы получили запрос на сброс пароля для вашего аккаунта на платформе «ЕГЭ-2026 Банк ФИПИ».\n"
        f"Перейдите по одноразовой ссылке (действует {ttl_minutes} мин.):\n\n"
        f"{reset_url}\n\n"
        "Если вы не запрашивали сброс пароля, просто проигнорируйте это письмо.\n"
    )

    try:
        with smtplib.SMTP(cfg.smtp_host.strip(), cfg.smtp_port, timeout=10.0) as smtp:
            if cfg.smtp_use_tls:
                smtp.starttls()
            if cfg.smtp_username.strip():
                smtp.login(cfg.smtp_username.strip(), cfg.smtp_password)
            smtp.send_message(msg)
        return True
    except (OSError, smtplib.SMTPException) as exc:
        logger.warning("SMTP password reset delivery failed: %s", exc.__class__.__name__)
        return False
