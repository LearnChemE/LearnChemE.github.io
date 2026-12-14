import { createEffect, type Component, type Signal } from "solid-js";
import "./Modal.css"

interface ModalProps {
    key: string;
    title: string;
    BodyHTML: Component;
    show: Signal<boolean>;
};

export const Modal: Component<ModalProps> = ({ key, title, BodyHTML, show }) => {
    const [getShow, setShow] = show;

    const hideIfClickedOut = (e: MouseEvent) => {
        if (!ref.contains(e.target as Node)) {
            console.log("hiding modal")
            setShow(false);
        }
    }

    let ref!: HTMLDivElement;
    // Hide when clicked 
    // Create effect to make sure show is subscribed
    createEffect(() => getShow(), 
        (showing) => {    
            // If showing, attach an event listener to leave
            if (showing) {
                console.log("attaching click listener to hide modal")
                // Delay the attachment to avoid immediately hiding the modal when it is opened
                setTimeout(() => document.addEventListener("click", hideIfClickedOut), 10);
            }
            else {
                document.removeEventListener("click", hideIfClickedOut);
            }
    });

    return (
    <div id={`${key}-modal`} class="modal" style={`display: ${getShow() ? "block" : "none"};`}>
        <div ref={ref} class="modal-content">
            <span class="close-btn" onClick={() => setShow(false)}>&times;</span>
            <div class="modal-header">
                <h2> { title } </h2>
            </div>
            <div class="modal-body">
                <BodyHTML />
            </div>
        </div>
    </div>
    );
}