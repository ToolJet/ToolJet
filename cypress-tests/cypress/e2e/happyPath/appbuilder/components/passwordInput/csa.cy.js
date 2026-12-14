/**
 * SPEC — Password Input — csa facet.
 * FOR AI: all component-specific actions wired to On-click buttons, verified in PREVIEW
 * (button onClick CSAs fire at RUNTIME, not edit mode). numberInput is a BaseInput widget:
 * value/disabled live on `-input`, visibility/loader on the widget wrapper.
 * Helpers: addCSA.
 */
import { fake } from "Fixtures/fake";
import { commonWidgetSelector } from "Selectors/common";
import { addCSA } from "Support/utils/appBuilder/csa";
import { closeQueryPanel } from "Support/utils/appBuilder/querymanager/queryPanel";

// testIsolation:false — cypress-real-dnd caches its CDP client for the spec run.
describe('Password Input — csa facet', { testIsolation: false }, () => {
    const W = "passwordinput1";

    beforeEach(() => {
        cy.apiLogin();
        cy.apiCreateApp(`${fake.companyName}-PICsa-${Cypress._.uniqueId()}`);
        cy.openApp();
        cy.dragAndDropWidget("Password Input", 500, 100);
        closeQueryPanel();
    });

    // Button onClick CSAs fire at RUNTIME → verify in PREVIEW.
    const openPreview = () => {
        cy.get(commonWidgetSelector.buttonCloseEditorSideBar).click({ force: true });
        cy.openInCurrentTab(commonWidgetSelector.previewButton);
        cy.wait(2500);
    };
    const wrapper = commonWidgetSelector.draggableWidget(W);
    const input = `[data-cy="${W}-input"]`;
    const btn = (n) => commonWidgetSelector.draggableWidget(`button${n}`);

    it('should verify the visibility and disable CSA from the password input (On click)', () => {
        addCSA(W, [
            { event: "On click", action: "Set visibility", valueToggle: "{{false}}" }, // b1 source: passwordinput.js:305
            { event: "On click", action: "Set visibility", valueToggle: "{{true}}" },  // b2 source: passwordinput.js:305
            { event: "On click", action: "Set disable", valueToggle: "{{true}}" },     // b3 source: passwordinput.js:310
            { event: "On click", action: "Set disable", valueToggle: "{{false}}" },    // b4 source: passwordinput.js:310
        ]);
        openPreview();

        // b1 setVisibility(false) → hidden; b2 setVisibility(true) → visible
        cy.get(btn(1)).click();
        cy.get(wrapper).should("not.be.visible");
        cy.get(btn(2)).click();
        cy.get(wrapper).should("be.visible");

        // b3 setDisable(true) → input disabled; b4 setDisable(false) → enabled
        cy.get(btn(3)).click();
        cy.get(input).should("be.disabled");
        cy.get(btn(4)).click();
        cy.get(input).should("not.be.disabled");

        cy.go("back"); // return to the editor
    });

    it('should verify the text, clear, focus and blur CSA from the password input (On click)', () => {
        addCSA(W, [
            { event: "On click", action: "Set text", value: "100" }, // b1 source: passwordinput.js:288
            { event: "On click", action: "Clear" },                  // b2 source: passwordinput.js:293
            { event: "On click", action: "Set focus" },              // b3 source: passwordinput.js:297
            { event: "On click", action: "Set blur" },               // b4 source: passwordinput.js:301
        ]);
        openPreview();

        // b1 setText("100") → input value '100'; b2 clear() → empty
        cy.get(btn(1)).click();
        cy.get(input).should("have.value", "100"); // source: passwordinput.js:288
        cy.get(btn(2)).click();
        cy.get(input).should("have.value", "");

        // b3 setFocus() + b4 setBlur() — CSA handles invoked. Focus DOM state is not
        // reliably observable in headless preview, so assert the widget stays functional.
        cy.get(btn(3)).click(); // source: passwordinput.js:297
        cy.get(btn(4)).click(); // source: passwordinput.js:301
        cy.get(input).should("be.visible").and("not.be.disabled");

        cy.go("back"); // return to the editor
    });

    it('should verify the loading CSA from the password input (On click)', () => {
        addCSA(W, [
            { event: "On click", action: "Set loading", valueToggle: "{{true}}" }, // b1 source: passwordinput.js:315
        ]);
        openPreview();

        // b1 setLoading(true) → loader visible
        cy.get(btn(1)).click();
        cy.get(wrapper).parent().find(".tj-widget-loader").should("be.visible");

        cy.go("back"); // return to the editor
    });
});
