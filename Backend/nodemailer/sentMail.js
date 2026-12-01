const path = require('path');
const nodeMailer = require('nodemailer');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const sendMail = async (emails, arg2, arg3) => {
    const brevoApiKey = process.env.BREVO_API_KEY ? process.env.BREVO_API_KEY.trim() : '';
    const senderEmail = (
        process.env.BREVO_SENDER_EMAIL ||
        process.env.ADMIN_EMAIL ||
        ''
    ).trim();
    const pass = process.env.PASS ? process.env.PASS.trim() : '';

    if (!senderEmail || (!brevoApiKey && !pass)) {
        console.error('[sendMail] Email sender or credentials are not configured.');
        throw new Error('Email transport is not configured.');
    }

    let subject = 'Your AURA Verification OTP';
    let otpCode = '';
    let messageBody = '';

    if (typeof arg2 === 'number' || (typeof arg2 === 'string' && /^\d{4,8}$/.test(arg2.trim()))) {
        otpCode = String(arg2).trim();
        const purpose = typeof arg3 === 'string' ? arg3 : 'verification';
        subject = purpose === 'password-reset'
            ? 'Reset your AURA password'
            : purpose === 'username-recovery'
                ? 'Recover your AURA username'
                : 'Your AURA Verification OTP';
        messageBody = `Your single-use 6-digit verification code is: <strong>${otpCode}</strong>.<br/>This code will expire in 10 minutes. If you did not request it, you can safely ignore this email.`;
    } else {
        subject = typeof arg2 === 'string' && arg2 ? arg2 : 'Your AURA Verification OTP';
        const rawMessage = typeof arg3 === 'string' ? arg3 : '';
        const match = rawMessage.match(/\b\d{6}\b/);
        otpCode = match ? match[0] : '';
        messageBody = rawMessage.replace(/\n/g, '<br/>');
    }

    const htmlContent = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 540px; margin: 0 auto; padding: 24px; background: #faf9f6; border: 1px solid #e8e2d8; border-radius: 14px; color: #1c271d;">
        <div style="margin-bottom: 16px;">
            <span style="display: inline-block; background: #23472d; color: #ffffff; font-weight: 800; font-size: 13px; padding: 4px 10px; border-radius: 6px;">AURA</span>
            <span style="margin-left: 8px; font-weight: 700; color: #23472d; font-size: 14px;">AI Healthcare &amp; Wellness</span>
        </div>
        <h2 style="margin: 0 0 12px; font-size: 20px; color: #1c271d;">${subject}</h2>
        ${otpCode ? `
        <div style="background: #ffffff; border: 1.5px dashed #23472d; border-radius: 10px; padding: 16px; text-align: center; margin: 18px 0;">
            <span style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #636d60; font-weight: 600;">Your One-Time Code</span>
            <div style="font-size: 32px; font-weight: 800; letter-spacing: 0.18em; color: #1c271d; margin-top: 4px;">${otpCode}</div>
        </div>` : ''}
        <p style="font-size: 13.5px; line-height: 1.5; color: #475345; margin: 12px 0;">
            ${messageBody}
        </p>
        <hr style="border: none; border-top: 1px solid #e8e2d8; margin: 20px 0 12px;" />
        <p style="font-size: 11.5px; color: #8a9487; margin: 0;">
            This is an automated notification from AURA AI Healthcare. Never share your verification code with anyone.
        </p>
    </div>
    `;

    if (brevoApiKey) {
        const recipientList = (Array.isArray(emails) ? emails : String(emails || '').split(','))
            .map((entry) => String(entry || '').trim())
            .filter(Boolean)
            .map((email) => ({ email }));

        try {
            const response = await fetch('https://api.brevo.com/v3/smtp/email', {
                method: 'POST',
                headers: {
                    'api-key': brevoApiKey,
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                },
                body: JSON.stringify({
                    sender: { name: 'AURA Healthcare', email: senderEmail },
                    to: recipientList,
                    subject,
                    htmlContent,
                }),
                signal: AbortSignal.timeout(15000),
            });

            if (!response.ok) {
                const detail = await response.text().catch(() => '');
                throw new Error(`Brevo API error (${response.status}): ${detail}`);
            }

            const data = await response.json().catch(() => ({}));
            console.log(`[sendMail] OTP email sent via Brevo to ${emails} (Message ID: ${data.messageId || 'ok'})`);
            return data;
        } catch (sendError) {
            console.error(`[sendMail] Failed to send Brevo email to ${emails}:`, sendError.message);
            throw sendError;
        }
    }

    const transporter = nodeMailer.createTransport({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
        auth: {
            user: senderEmail,
            pass: pass
        }
    });

    try {
        const info = await transporter.sendMail({
            from: `"AURA Healthcare" <${senderEmail}>`,
            to: emails,
            subject,
            html: htmlContent,
        });
        console.log(`[sendMail] OTP email sent successfully to ${emails} (Message ID: ${info.messageId})`);
        return info;
    } catch (sendError) {
        console.error(`[sendMail] Failed to send email to ${emails}:`, sendError.message);
        throw sendError;
    }
};

module.exports = sendMail;
