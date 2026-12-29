# Speech

**Word count: 224 words** (about 1.5 minutes). The 30-second version has 84 words.

## Full version

What happens when one of your servers dies while people are using it? In a good system, most users never notice. I built a small one to see how.

Think of a busy pizza company. Small shops near you keep popular pizzas ready. That is a CDN. At the main shop, one person sends each customer to a free counter. That is a load balancer. And in the kitchen, a helper stands next to each cook, checks who is asking, and asks again if something fails. That is a service mesh.

My project runs all three on my laptop, with real traffic and simulated users.

Now I kill one app server. For two or three seconds, the balancer still tries it. Then the health checks fail, and it is out. The total traffic stays almost the same. A few requests can fail here, the ones that were already running on that server. I show that number.

Next, I stop the origin, the server that owns the files. The edge servers keep sending their saved copies. The copies are old, but users still get them.

At a bigger scale, the ideas stay the same. You get many edge locations, more than one balancer, and a control plane that manages all the helpers.

What I learned: failure is normal, so plan where each request goes next.

## 30-second version

What happens when a server dies while people are using it? I built a small system to find out. A CDN keeps copies of files near the user. A load balancer shares the work between servers. A service mesh protects the calls between services. When I kill one server, health checks remove it in about three seconds, and traffic continues. When I stop the origin, the edge still sends its saved copies. My lesson: failure is normal, so plan where each request goes next.
