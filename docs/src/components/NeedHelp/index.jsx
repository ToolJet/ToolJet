import React from 'react';
import { MessageCircle } from 'lucide-react';
import './NeedHelp.css';

/**
 * The "Need help?" bar on the home page and at the end of docs pages.
 * The home-page class opts its links out of the article link styles in
 * custom.css and design-system.css.
 */
export default function NeedHelp() {
    return (
        <aside aria-label="Get help" className="tj-help home-page">
            <span><MessageCircle size={18} aria-hidden="true" />Need help?</span>
            <a href="https://tooljet.com/slack">Ask in Slack</a>
            <a href="https://github.com/ToolJet/ToolJet/issues">Report an issue on GitHub</a>
            <a href="mailto:support@tooljet.com">Email support</a>
            <a href="https://www.tooljet.com/schedule-demo">Talk to sales</a>
        </aside>
    );
}
